#!/usr/bin/env python3
"""bilder.py - frei lizenzierte Bilder von Wikimedia Commons suchen und herunterladen.

  python3 bilder.py suche "Feuerwerk Berlin" [--max 8]          # Treffer mit Lizenz zeigen
  python3 bilder.py hole "Feuerwerk Berlin" -o bilder/ [--max 3] # herunterladen + quellen.json schreiben
  python3 bilder.py nachweis bilder/                             # Bildnachweis für die Videobeschreibung

Genommen werden nur Bilder, die gemeinfrei sind oder unter CC0 oder CC BY stehen. Mit --sa auch
CC BY-SA. Jede Datei bekommt einen Eintrag in quellen.json (Urheber, Lizenz, Seite); der
Bildnachweis MUSS in die Videobeschreibung. Nur Python-Standardbibliothek.
"""
import argparse
import html
import json
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = "https://commons.wikimedia.org/w/api.php"
UA = "yt-studio-bilder/1.0 (image search for video production)"
FREE = ("cc0", "public domain", "pd", "cc by ", "cc-by-")
MIN_WIDTH = 1200


def die(msg):
    sys.exit(f"bilder.py: {msg}")


def get(url, binary=False):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    host = urllib.parse.urlsplit(url).netloc
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
            break
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 4:          # Wikimedia bremst: warten, wie verlangt, dann noch einmal
                time.sleep(min(60, int(e.headers.get("Retry-After") or 10) + 2))
                continue
            die(f"{host} antwortet mit {e.code}" + (" (zu viele Anfragen, später noch einmal versuchen)" if e.code == 429 else ""))
        except urllib.error.URLError as e:
            die(f"{host} ist nicht erreichbar: {e.reason}")
    return data if binary else json.loads(data)


def clean(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", s or ""))).strip()


def allowed(lic, sa):
    l = lic.lower()
    if "nc" in l.split("-") or "nd" in l.split("-") or " nc" in l or " nd" in l:
        return False
    if "sa" in re.split(r"[- ]", l):
        return sa
    return any(l.startswith(p) or p in l for p in FREE)


def search(query, limit, sa):
    params = {"action": "query", "format": "json", "generator": "search",
              "gsrsearch": f"{query} filetype:bitmap", "gsrnamespace": "6", "gsrlimit": "40",
              "prop": "imageinfo", "iiprop": "url|extmetadata|size|mime"}
    for attempt in range(4):
        data = get(API + "?" + urllib.parse.urlencode(params))
        err = data.get("error")
        if not err:
            break
        if attempt == 3:
            die(f"Wikimedia Commons meldet: {err.get('info', err.get('code'))} Später noch einmal versuchen.")
        time.sleep(15 * (attempt + 1))
    pages = sorted((data.get("query") or {}).get("pages", {}).values(), key=lambda p: p.get("index", 0))
    out = []
    for p in pages:
        info = (p.get("imageinfo") or [{}])[0]
        meta = info.get("extmetadata") or {}
        lic = clean((meta.get("LicenseShortName") or {}).get("value"))
        if info.get("mime") not in ("image/jpeg", "image/png") or info.get("width", 0) < MIN_WIDTH:
            continue
        if not lic or not allowed(lic, sa):
            continue
        out.append({"titel": p["title"].replace("File:", ""), "urheber": clean((meta.get("Artist") or {}).get("value"))[:120]
                    or "unbekannt", "lizenz": lic, "lizenz_url": clean((meta.get("LicenseUrl") or {}).get("value")),
                    "seite": info.get("descriptionurl"), "url": info.get("url"),
                    "breite": info.get("width"), "hoehe": info.get("height")})
        if len(out) >= limit:
            break
    return out


def credit(e):
    return f"{e['titel']}: {e['urheber']}, {e['lizenz']}, {e['seite']}"


def cmd_suche(a):
    hits = search(a.query, a.max, a.sa)
    if not hits:
        print("Keine frei lizenzierten Treffer. Anderen Suchbegriff probieren (Englisch findet oft mehr).")
    for i, e in enumerate(hits, 1):
        print(f"{i}. {e['titel']}  [{e['lizenz']}]  {e['breite']}x{e['hoehe']}  {e['urheber']}")


def cmd_hole(a):
    hits = search(a.query, a.max, a.sa)
    if not hits:
        die("keine frei lizenzierten Treffer; anderen Suchbegriff probieren")
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    reg = out / "quellen.json"
    known = json.loads(reg.read_text(encoding="utf-8")) if reg.exists() else []
    for e in hits:
        name = re.sub(r"[^a-z0-9]+", "-", e["titel"].rsplit(".", 1)[0].lower()).strip("-")[:60] + ".jpg"
        raw = out / (name + ".original")
        raw.write_bytes(get(e["url"], binary=True))
        # Originale sind oft riesig: auf höchstens 2560 Pixel Breite verkleinern
        r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(raw), "-vf", "scale='min(2560,iw)':-2",
                            "-frames:v", "1", "-q:v", "3", str(out / name)], capture_output=True, text=True) \
            if shutil.which("ffmpeg") else None
        if r is None or r.returncode:
            raw.replace(out / name)
        else:
            raw.unlink()
        time.sleep(1)                                  # Wikimedia nicht mit Anfragen überrennen
        e = {**e, "datei": name, "suche": a.query}
        known = [k for k in known if k.get("datei") != name] + [e]
        # Nach jedem Bild speichern: bricht ein späterer Download ab, bleibt der Nachweis erhalten
        reg.write_text(json.dumps(known, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"{out / name}  [{e['lizenz']}]  {e['urheber']}")


def cmd_nachweis(a):
    reg = Path(a.ordner) / "quellen.json"
    if not reg.exists():
        die(f"{reg} fehlt")
    print("Bildnachweis:")
    for e in json.loads(reg.read_text(encoding="utf-8")):
        print("- " + credit(e))


def main():
    ap = argparse.ArgumentParser(description="Frei lizenzierte Bilder von Wikimedia Commons.")
    sub = ap.add_subparsers(dest="cmd")
    for name in ("suche", "hole"):
        s = sub.add_parser(name)
        s.add_argument("query")
        s.add_argument("--max", type=int, default=8 if name == "suche" else 3)
        s.add_argument("--sa", action="store_true", help="auch CC BY-SA zulassen")
        if name == "hole":
            s.add_argument("-o", "--out", required=True)
    n = sub.add_parser("nachweis"); n.add_argument("ordner")
    a = ap.parse_args()
    if a.cmd == "suche":
        cmd_suche(a)
    elif a.cmd == "hole":
        cmd_hole(a)
    elif a.cmd == "nachweis":
        cmd_nachweis(a)
    else:
        print(__doc__.strip())


if __name__ == "__main__":
    main()
