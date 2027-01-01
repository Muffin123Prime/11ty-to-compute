#!/usr/bin/env python3
"""ytapi.py - direkt mit YouTube sprechen (YouTube Data API v3), ohne Zwischendienst.

  python3 ytapi.py auth                       # einmalig verbinden (Code auf google.com/device eingeben)
  python3 ytapi.py whoami                     # welcher Kanal ist verbunden?
  python3 ytapi.py upload video.mp4 --title "..." --desc beschreibung.txt [--tags a,b] [--privacy private]
                   [--thumb thumb.jpg] [--schedule 2027-01-05T17:00:00Z] [--short] [--dry-run]
  python3 ytapi.py videos [--max 10]          # die letzten Uploads mit Aufrufen
  python3 ytapi.py comments [--video ID] [--max 50] [--unanswered] [--json]
  python3 ytapi.py reply KOMMENTAR_ID "Text der Antwort" [--dry-run]

Zugangsdaten kommen aus der Umgebung oder aus ~/.claude/youtube/.env (oder ./youtube/.env):

  YT_CLIENT_ID=...        # OAuth-Client vom Typ "Fernseher und Geräte mit begrenzter Eingabe"
  YT_CLIENT_SECRET=...
  YT_REFRESH_TOKEN=...    # schreibt "auth" in die .env; für Cloud-Sitzungen als Umgebungsvariable hinterlegen

Nur Python-Standardbibliothek. Wichtig: Google schaltet Videos, die über ein NICHT geprüftes
API-Projekt hochgeladen werden, fest auf "privat". Öffentlich geht erst nach Googles API-Prüfung
(oder über Blotato, siehe publish.py).
"""
import argparse
import datetime as dt
import json
import mimetypes
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = os.environ.get("YT_API_BASE", "https://www.googleapis.com/youtube/v3")
UPLOAD = os.environ.get("YT_UPLOAD_BASE", "https://www.googleapis.com/upload/youtube/v3")
OAUTH = os.environ.get("YT_OAUTH_BASE", "https://oauth2.googleapis.com")
SCOPE = "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.force-ssl"
ENV_FILES = [Path.home() / ".claude" / "youtube" / ".env", Path.cwd() / "youtube" / ".env",
             Path(__file__).resolve().parents[3] / "youtube" / ".env"]
LOG = Path.home() / ".claude" / "youtube" / "log.md"
CHUNK = int(os.environ.get("YT_CHUNK", 8 * 1024 * 1024))   # Vielfaches von 256 KB


def die(msg):
    sys.exit(f"ytapi.py: {msg}")


def load_env():
    for p in ENV_FILES:
        if p.exists():
            for line in p.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, _, v = line.partition("=")
                    os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def need(key):
    v = os.environ.get(key, "").strip()
    if not v:
        die(f"{key} fehlt. Eintragen in {ENV_FILES[0]} oder als Umgebungsvariable (siehe ANLEITUNG.md).")
    return v


def http(method, url, headers=None, data=None, timeout=120, ok=(200, 201)):
    """Gibt (status, header, body-bytes) zurück. Bricht bei unerwartetem Status mit klarer Meldung ab."""
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        body = e.read()
        if e.code in ok:
            return e.code, e.headers, body
        try:
            err = json.loads(body).get("error", {})
            msg = err.get("message") if isinstance(err, dict) else str(err)
            reason = (err.get("errors") or [{}])[0].get("reason", "") if isinstance(err, dict) else ""
        except (ValueError, AttributeError):
            msg, reason = body[:300].decode(errors="replace"), ""
        hint = ""
        if reason == "quotaExceeded":
            hint = " Das Tageskontingent der API ist aufgebraucht; morgen geht es wieder."
        elif reason in ("commentsDisabled", "forbidden"):
            hint = " YouTube erlaubt diese Aktion für dieses Video oder diesen Kanal nicht."
        elif e.code == 401:
            hint = " Die Verbindung ist abgelaufen: python3 ytapi.py auth neu ausführen."
        die(f"YouTube antwortet mit {e.code} {reason}: {msg}.{hint}")
    except urllib.error.URLError as e:
        die(f"{urllib.parse.urlsplit(url).netloc} ist nicht erreichbar: {e.reason}")


_token = {"value": None, "until": 0}


def access_token():
    if _token["value"] and time.time() < _token["until"]:
        return _token["value"]
    body = urllib.parse.urlencode({"client_id": need("YT_CLIENT_ID"), "client_secret": need("YT_CLIENT_SECRET"),
                                   "refresh_token": need("YT_REFRESH_TOKEN"), "grant_type": "refresh_token"}).encode()
    req = urllib.request.Request(OAUTH + "/token", data=body, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            tok = json.loads(r.read())
    except urllib.error.HTTPError as e:
        die(f"Anmeldung bei Google abgelehnt ({e.code}): {e.read()[:200].decode(errors='replace')}. "
            f"Neu verbinden: python3 ytapi.py auth")
    except urllib.error.URLError as e:
        die(f"Google-Anmeldung nicht erreichbar: {e.reason}")
    _token.update(value=tok["access_token"], until=time.time() + int(tok.get("expires_in", 3000)) - 60)
    return _token["value"]


def api(method, path, params=None, body=None):
    url = f"{API}/{path}"
    if params:
        url += "?" + urllib.parse.urlencode(params)
    headers = {"Authorization": "Bearer " + access_token(), "Accept": "application/json"}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    _, _, raw = http(method, url, headers, data)
    return json.loads(raw) if raw else {}


def log(line):
    try:
        LOG.parent.mkdir(parents=True, exist_ok=True)
        with LOG.open("a", encoding="utf-8") as f:
            f.write(f"- {dt.datetime.now():%Y-%m-%d %H:%M} | {line}\n")
    except OSError:
        pass


# ── Befehle ───────────────────────────────────────────────────────────────────

def cmd_auth(args):
    cid, secret = need("YT_CLIENT_ID"), need("YT_CLIENT_SECRET")
    _, _, raw = http("POST", OAUTH + "/device/code",
                     data=urllib.parse.urlencode({"client_id": cid, "scope": SCOPE}).encode())
    d = json.loads(raw)
    print(f"\n  1. Öffne  {d['verification_url']}\n  2. Gib diesen Code ein:  {d['user_code']}\n"
          f"  3. Wähle den YouTube-Kanal und erlaube den Zugriff.\n\nIch warte ...", flush=True)
    deadline = time.time() + int(d.get("expires_in", 1800))
    wait = int(d.get("interval", 5))
    while time.time() < deadline:
        time.sleep(wait)
        body = urllib.parse.urlencode({"client_id": cid, "client_secret": secret, "device_code": d["device_code"],
                                       "grant_type": "urn:ietf:params:oauth:grant-type:device_code"}).encode()
        st, _, raw = http("POST", OAUTH + "/token", data=body, ok=(200, 400, 428))
        tok = json.loads(raw)
        if st == 200 and tok.get("refresh_token"):
            target = Path(args.env) if args.env else ENV_FILES[0]
            target.parent.mkdir(parents=True, exist_ok=True)
            lines = [ln for ln in (target.read_text(encoding="utf-8").splitlines() if target.exists() else [])
                     if not ln.startswith("YT_REFRESH_TOKEN=")]
            lines.append("YT_REFRESH_TOKEN=" + tok["refresh_token"])
            target.write_text("\n".join(lines) + "\n", encoding="utf-8")
            target.chmod(0o600)
            print(f"Verbunden. Der Schlüssel steht in {target} (Zeile YT_REFRESH_TOKEN).\n"
                  f"Für Cloud-Sitzungen diesen Wert als Umgebungsvariable YT_REFRESH_TOKEN hinterlegen.")
            return
        err = tok.get("error")
        if err == "slow_down":
            wait += 5
        elif err not in ("authorization_pending", None):
            die(f"Google hat die Verbindung abgelehnt: {err}")
    die("Zeit abgelaufen. Noch einmal versuchen: python3 ytapi.py auth")


def my_channel():
    items = api("GET", "channels", {"part": "snippet,statistics,contentDetails", "mine": "true"}).get("items", [])
    if not items:
        die("mit diesem Google-Konto ist kein YouTube-Kanal verbunden")
    return items[0]


def cmd_whoami(args):
    c = my_channel()
    s = c.get("statistics", {})
    print(f"Kanal: {c['snippet']['title']}  ({c['id']})  {s.get('subscriberCount', '?')} Abos, "
          f"{s.get('videoCount', '?')} Videos, {s.get('viewCount', '?')} Aufrufe")


def read_text(src):
    if not src:
        return ""
    if src == "-":
        return sys.stdin.read().strip("\n")
    p = Path(src)
    if not p.exists():
        die(f"Datei nicht gefunden: {p}")
    return p.read_text(encoding="utf-8").strip("\n")


def cmd_upload(args):
    video = Path(args.video)
    if not video.exists():
        die(f"Video nicht gefunden: {video}")
    title = args.title.strip()
    desc = read_text(args.desc)
    if args.short and "#shorts" not in (title + desc).lower():
        desc = (desc + "\n\n#Shorts").strip()
    if not title or len(title) > 100:
        die(f"der Titel hat {len(title)} Zeichen; YouTube erlaubt 1 bis 100")
    if len(desc.encode("utf-8")) > 5000:
        die(f"die Beschreibung hat {len(desc.encode('utf-8'))} Bytes; YouTube erlaubt 5000")
    if "<" in title + desc or ">" in title + desc:
        die("Titel und Beschreibung dürfen < und > nicht enthalten (YouTube lehnt das ab)")
    tags = [t.strip() for t in (args.tags or "").split(",") if t.strip()]
    if sum(len(t) + 3 for t in tags) > 500:
        die("die Tags sind zusammen länger als 500 Zeichen")
    status = {"privacyStatus": args.privacy, "selfDeclaredMadeForKids": False}
    if args.schedule:
        try:
            when = dt.datetime.fromisoformat(args.schedule.replace("Z", "+00:00"))
        except ValueError:
            die(f"--schedule braucht eine Zeit wie 2027-01-05T17:00:00Z, nicht {args.schedule!r}")
        if when.tzinfo is None:
            die("--schedule braucht eine Zeitzone (Z für UTC oder +01:00)")
        if when <= dt.datetime.now(dt.timezone.utc):
            die("--schedule liegt in der Vergangenheit")
        status.update(privacyStatus="private", publishAt=when.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"))
    meta = {"snippet": {"title": title, "description": desc, "tags": tags, "categoryId": str(args.category),
                        "defaultLanguage": args.lang, "defaultAudioLanguage": args.lang},
            "status": status}
    if args.thumb and not Path(args.thumb).exists():
        die(f"Thumbnail nicht gefunden: {args.thumb}")
    if args.dry_run:
        print(json.dumps({"file": str(video), "bytes": video.stat().st_size, "thumb": args.thumb, **meta},
                         indent=2, ensure_ascii=False))
        return

    size = video.stat().st_size
    ctype = mimetypes.guess_type(video.name)[0] or "video/mp4"
    qs = urllib.parse.urlencode({"uploadType": "resumable", "part": "snippet,status",
                                 "notifySubscribers": "true" if args.notify else "false"})
    _, hdr, _ = http("POST", f"{UPLOAD}/videos?{qs}",
                     {"Authorization": "Bearer " + access_token(), "Content-Type": "application/json; charset=UTF-8",
                      "X-Upload-Content-Length": str(size), "X-Upload-Content-Type": ctype},
                     json.dumps(meta).encode())
    session = hdr.get("Location")
    if not session:
        die("YouTube hat keine Upload-Adresse geliefert")
    print(f"Lade {video.name} hoch ({size / 1e6:.1f} MB) ...", flush=True)
    sent, result, tries = 0, None, 0
    with video.open("rb") as f:
        while sent < size:
            f.seek(sent)
            chunk = f.read(CHUNK)
            headers = {"Authorization": "Bearer " + access_token(), "Content-Type": ctype,
                       "Content-Length": str(len(chunk)), "Content-Range": f"bytes {sent}-{sent + len(chunk) - 1}/{size}"}
            req = urllib.request.Request(session, data=chunk, headers=headers, method="PUT")
            try:
                with urllib.request.urlopen(req, timeout=600) as r:
                    result = json.loads(r.read())
                    sent = size
            except urllib.error.HTTPError as e:
                if e.code == 308:                                  # Teil angekommen, weiter
                    rng = e.headers.get("Range")
                    sent = int(rng.split("-")[1]) + 1 if rng else sent + len(chunk)
                    tries = 0
                    print(f"  {100 * sent // size} %", flush=True)
                elif e.code in (500, 502, 503, 504) and tries < 5:
                    tries += 1
                    time.sleep(2 ** tries)
                else:
                    die(f"Upload abgebrochen ({e.code}): {e.read()[:300].decode(errors='replace')}")
            except urllib.error.URLError as e:
                if tries < 5:
                    tries += 1
                    time.sleep(2 ** tries)
                else:
                    die(f"Upload abgebrochen: {e.reason}")
    vid = (result or {}).get("id")
    if not vid:
        die(f"Upload ohne Video-ID beendet: {str(result)[:300]}")
    got = (result.get("status") or {}).get("privacyStatus", "?")
    url = f"https://youtu.be/{vid}"
    print(f"HOCHGELADEN {url}  Sichtbarkeit: {got}" + (f", geplant für {status['publishAt']}" if args.schedule else ""))
    if got != args.privacy and not args.schedule:
        print(f"ACHTUNG: gewünscht war {args.privacy}, YouTube hat {got} gesetzt. Bei nicht geprüften "
              f"API-Projekten sperrt Google Uploads auf privat.")
    if args.thumb:
        t = Path(args.thumb)
        http("POST", f"{UPLOAD}/thumbnails/set?" + urllib.parse.urlencode({"videoId": vid, "uploadType": "media"}),
             {"Authorization": "Bearer " + access_token(),
              "Content-Type": mimetypes.guess_type(t.name)[0] or "image/jpeg"}, t.read_bytes())
        print("Thumbnail gesetzt.")
    log(f"upload | {got} | {url} | {title[:120]}")


def cmd_videos(args):
    ch = my_channel()
    pl = ch["contentDetails"]["relatedPlaylists"]["uploads"]
    items = api("GET", "playlistItems", {"part": "contentDetails", "playlistId": pl,
                                         "maxResults": min(50, args.max)}).get("items", [])
    ids = [i["contentDetails"]["videoId"] for i in items]
    if not ids:
        print("Noch keine Uploads.")
        return
    vids = api("GET", "videos", {"part": "snippet,statistics,status", "id": ",".join(ids)}).get("items", [])
    if args.json:
        print(json.dumps(vids, indent=2, ensure_ascii=False))
        return
    for v in vids:
        s = v.get("statistics", {})
        print(f"{v['id']}  {v['snippet']['publishedAt'][:10]}  {v['status']['privacyStatus']:<8} "
              f"{int(s.get('viewCount', 0)):>8} Aufrufe  {int(s.get('commentCount', 0)):>4} Komm.  {v['snippet']['title']}")


def cmd_comments(args):
    ch = my_channel()
    params = {"part": "snippet,replies", "maxResults": min(100, args.max), "order": "time", "textFormat": "plainText"}
    if args.video:
        params["videoId"] = args.video
    else:
        params["allThreadsRelatedToChannelId"] = ch["id"]
    out = []
    for th in api("GET", "commentThreads", params).get("items", []):
        top = th["snippet"]["topLevelComment"]
        sn = top["snippet"]
        replies = (th.get("replies") or {}).get("comments", [])
        mine = any(r["snippet"].get("authorChannelId", {}).get("value") == ch["id"] for r in replies)
        own = sn.get("authorChannelId", {}).get("value") == ch["id"]
        if args.unanswered and (mine or own):
            continue
        out.append({"id": top["id"], "video": sn.get("videoId"), "author": sn.get("authorDisplayName"),
                    "text": sn.get("textDisplay"), "likes": sn.get("likeCount", 0),
                    "date": sn.get("publishedAt", "")[:10], "answered": mine, "replies": len(replies)})
    if args.json:
        print(json.dumps(out, indent=2, ensure_ascii=False))
        return
    if not out:
        print("Keine (offenen) Kommentare.")
    for c in out:
        print(f"{c['id']}  {c['date']}  Video {c['video']}  {'beantwortet' if c['answered'] else 'OFFEN':<11} "
              f"{c['author']}: {c['text'][:200]!r}")


def cmd_reply(args):
    text = args.text.strip()
    if not text:
        die("die Antwort ist leer")
    if len(text) > 9500:
        die("die Antwort ist zu lang (YouTube erlaubt etwa 10.000 Zeichen)")
    body = {"snippet": {"parentId": args.comment_id, "textOriginal": text}}
    if args.dry_run:
        print(json.dumps(body, indent=2, ensure_ascii=False))
        return
    r = api("POST", "comments", {"part": "snippet"}, body)
    print(f"GEANTWORTET {r.get('id', '?')}")
    log(f"reply | {args.comment_id} | {text[:120]}")


def main():
    ap = argparse.ArgumentParser(description="YouTube Data API: hochladen, Kommentare, Antworten.")
    sub = ap.add_subparsers(dest="cmd")
    a = sub.add_parser("auth"); a.add_argument("--env", help="in diese .env-Datei schreiben")
    sub.add_parser("whoami")
    u = sub.add_parser("upload")
    u.add_argument("video"); u.add_argument("--title", required=True); u.add_argument("--desc", default="")
    u.add_argument("--tags", default=""); u.add_argument("--privacy", default="private",
                                                         choices=("private", "unlisted", "public"))
    u.add_argument("--thumb"); u.add_argument("--schedule"); u.add_argument("--short", action="store_true")
    u.add_argument("--category", default=22); u.add_argument("--lang", default="de")
    u.add_argument("--notify", action="store_true"); u.add_argument("--dry-run", action="store_true")
    v = sub.add_parser("videos"); v.add_argument("--max", type=int, default=10); v.add_argument("--json", action="store_true")
    c = sub.add_parser("comments"); c.add_argument("--video"); c.add_argument("--max", type=int, default=50)
    c.add_argument("--unanswered", action="store_true"); c.add_argument("--json", action="store_true")
    r = sub.add_parser("reply"); r.add_argument("comment_id"); r.add_argument("text")
    r.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    if not args.cmd:
        print(__doc__.strip())
        return
    load_env()
    {"auth": cmd_auth, "whoami": cmd_whoami, "upload": cmd_upload, "videos": cmd_videos,
     "comments": cmd_comments, "reply": cmd_reply}[args.cmd](args)


if __name__ == "__main__":
    main()
