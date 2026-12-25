"""
Die App deiner KI: Chat, Wissensstand, Lernmaterial, Training, Werkzeuge.

  python app.py              # startet und öffnet den Browser
  python desktop.py          # dasselbe als eigenes Fenster (Desktop-App)

Keine Anmeldung, kein Internet. Der Server hört nur auf deinem PC (127.0.0.1).
Anfragen von fremden Webseiten werden abgewiesen, damit keine Webseite, die du
gerade offen hast, heimlich deine KI benutzen oder steuern kann.
"""

import startdiagnose   # zeigt beim Start, woran es gerade hängt (vor dem langsamen PyTorch-Import)

startdiagnose.beginnen()
startdiagnose.schritt("Lade die Rechen-Bibliothek (PyTorch) …")

import argparse
import base64
import json
import mimetypes
import os
import re
import subprocess
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

import torch  # noqa: E402,F401  (einzeln, damit man sieht, ob es daran hängt)

startdiagnose.schritt("Lade die App …")
import werkzeuge
import wissen
from werkzeuge import oberflaeche
from denken import Einstellungen, antworten, weiterschreiben
from gemeinsam import (ARBEIT, MODELLE, ORDNER, STOPP_DATEI, bestes_modell, dateien_finden, geraet,
                       geraet_name, json_laden, json_speichern, meta_laden, modell_laden, quellen_laden,
                       quellen_speichern, tokenizer_laden)
from modell import GROESSEN, Konfig

WEB = ORDNER / "web"
HOCHGELADEN = ORDNER / "daten" / "hochgeladen"
LOG_PFAD = ARBEIT / "aufgabe.log"


# ------------------------------------------------------------------ Modell
class Gehirn:
    """Hält das aktuelle Modell im Speicher und lädt es neu, wenn das Training es verbessert hat."""

    def __init__(self, dev):
        self.dev = dev
        self.sperre = threading.Lock()
        self.modell = self.tok = self.stand = None
        self.pfad, self.stempel = None, None

    def bereit(self, wunsch=None):
        pfad = (MODELLE / wunsch) if wunsch and (MODELLE / wunsch).exists() else bestes_modell(pflicht=False)
        if pfad is None:
            return False
        stempel = pfad.stat().st_mtime
        if pfad != self.pfad or stempel != self.stempel:
            self.modell, self.stand = modell_laden(pfad, self.dev)
            self.tok = tokenizer_laden()
            self.pfad, self.stempel = pfad, stempel
        return True


# ------------------------------------------------------------------ Aufgaben
class Aufgaben:
    """Startet lange Arbeiten (Vorbereiten, Training ...) als eigene Prozesse, eine nach der anderen."""

    BEFEHLE = {
        "lernen": ["lernen.py"],
        "vorbereiten": ["daten_vorbereiten.py"],
        "vortraining": ["trainieren.py"],
        "chat_training": ["trainieren.py", "--modus", "chat"],
        "gespraeche_aus_code": ["gespraeche_aus_code.py"],
        "werkzeug_uebungen": ["werkzeug_uebungen.py"],
        "gespraeche_vorbereiten": ["gespraeche_vorbereiten.py"],
        "dazulernen": ["dazulernen.py"],
        "wissen_messen": ["wissen.py"],
    }
    NAMEN = {"lernen": "Lernen", "vorbereiten": "Material vorbereiten", "vortraining": "Vortraining",
             "chat_training": "Gesprächs-Training", "gespraeche_aus_code": "Gespräche aus Code erzeugen",
             "werkzeug_uebungen": "Werkzeug-Übungen erzeugen",
             "gespraeche_vorbereiten": "Gespräche vorbereiten", "dazulernen": "Dazulernen",
             "wissen_messen": "Wissen messen"}

    def __init__(self):
        self.prozess, self.art, self.beginn, self.rc = None, None, None, None

    def laeuft(self):
        return self.prozess is not None and self.prozess.poll() is None

    def starten(self, art, zusatz):
        if self.laeuft():
            return f"Es läuft schon: {self.NAMEN[self.art]}"
        if training_fremd_aktiv() or lernen_aktiv():
            return "Sie lernt schon."
        ARBEIT.mkdir(exist_ok=True)
        befehl = [sys.executable, "-u", str(ORDNER / self.BEFEHLE[art][0])] + self.BEFEHLE[art][1:] + zusatz
        log = open(LOG_PFAD, "w", encoding="utf-8")
        log.write(f"$ {' '.join(Path(b).name if i < 2 else b for i, b in enumerate(befehl))}\n")
        log.flush()
        flags = 0x08000000 if os.name == "nt" else 0   # Windows: kein schwarzes Fenster
        self.prozess = subprocess.Popen(befehl, cwd=ORDNER, stdout=log, stderr=subprocess.STDOUT,
                                        env=dict(os.environ, PYTHONIOENCODING="utf-8"), creationflags=flags)
        self.art, self.beginn, self.rc = art, time.time(), None
        return None

    def stoppen(self):
        if self.art in ("lernen", "vortraining", "chat_training", "dazulernen") or training_fremd_aktiv() or lernen_aktiv():
            ARBEIT.mkdir(exist_ok=True)
            if (self.art == "lernen" and self.laeuft()) or lernen_aktiv():
                (ARBEIT / "LERNEN_STOPP").touch()
            STOPP_DATEI.touch()   # Training speichert und beendet sich sauber
            if self.laeuft() and self.art not in ("lernen", "vortraining", "chat_training", "dazulernen"):
                self.prozess.terminate()
            return "Wird gespeichert und angehalten ..."
        if self.laeuft():
            self.prozess.terminate()
            return "Abgebrochen."
        return "Es läuft nichts."

    def zustand(self):
        if self.prozess is not None and self.prozess.poll() is not None and self.rc is None:
            self.rc = self.prozess.returncode
        log = ""
        if LOG_PFAD.exists():
            with open(LOG_PFAD, "rb") as f:
                f.seek(max(0, LOG_PFAD.stat().st_size - 6000))
                log = f.read().decode("utf-8", errors="replace")
            log = "\n".join(log.splitlines()[-40:])
        return {"art": self.art, "name": self.NAMEN.get(self.art), "laeuft": self.laeuft(),
                "beginn": self.beginn, "rc": self.rc, "log": log}


def aktualisieren_version():
    return json_laden(ORDNER / "manifest.json").get("version", "?")


def gemerkt_anzahl():
    ordner = ORDNER / "gespraeche" / "gemerkt"
    return len(list(ordner.glob("*.txt"))) if ordner.exists() else 0


def lernen_aktiv():
    """Läuft "Jetzt lernen" (auch wenn das Fenster zwischendurch geschlossen war)?"""
    s = json_laden(ARBEIT / "lernen.json")
    return bool(s.get("aktiv")) and time.time() - s.get("puls", 0) < 60


def training_fremd_aktiv():
    """Läuft ein Training, das nicht aus der App gestartet wurde (z. B. im Terminal)?"""
    s = json_laden(ARBEIT / "training.json")
    return bool(s.get("laeuft")) and time.time() - s.get("aktualisiert", 0) < 600 and not (
        APP.aufgaben.laeuft() and APP.aufgaben.art in ("lernen", "vortraining", "chat_training", "dazulernen"))


# ------------------------------------------------------------------ Zustand der App
class App:
    def __init__(self, dev):
        self.dev = dev
        self.gehirn = Gehirn(dev)
        self.aufgaben = Aufgaben()
        self._modelle_cache = (None, {})
        self.abdruck = (None, 0)
        self.abdruck_neu = threading.Event()
        threading.Thread(target=self._abdruck_schleife, daemon=True).start()

    def _abdruck_schleife(self):
        """Prüft im Hintergrund, ob neues Lernmaterial da ist (auch bei Gigabytes ohne die App zu bremsen)."""
        import lernen
        while True:
            try:
                self.abdruck = lernen.fingerabdruck()
            except Exception:
                pass
            self.abdruck_neu.wait(20)
            self.abdruck_neu.clear()

    def modelle(self):
        stempel = tuple((p.name, p.stat().st_mtime) for p in sorted(MODELLE.glob("*.pt"))) if MODELLE.exists() else ()
        if stempel != self._modelle_cache[0]:
            self._modelle_cache = (stempel, wissen.modelle_uebersicht())
        return self._modelle_cache[1]

    def status(self):
        meta = meta_laden()
        modelle = self.modelle()
        training = json_laden(ARBEIT / "training.json")
        if training.get("laeuft") and time.time() - training.get("aktualisiert", 0) > 600:
            training["laeuft"] = False   # Fenster wurde hart geschlossen
        wissen_daten = json_laden(wissen.WISSEN_PFAD, {"messungen": []})
        vocab = meta.get("vocab_size", 16384)
        groessen = {}
        for name, g in GROESSEN.items():
            k = Konfig(vocab_size=vocab, **g)
            breite, schichten = k.breite, k.schichten
            versteckt = 64 * ((int(8 * breite / 3) + 63) // 64)
            param = vocab * breite + schichten * (4 * breite * breite + 3 * breite * versteckt)
            groessen[name] = {"parameter": param, **g}
        return {
            "geraet": self.dev, "geraet_name": geraet_name(), "meta": meta, "modelle": modelle,
            "geladen": self.gehirn.pfad.name if self.gehirn.pfad else None,
            "training": training, "aufgabe": self.aufgaben.zustand(),
            "quellen": [{"pfad": q, "da": Path(q).exists(), "eigen": q == str(ORDNER / "daten")} for q in quellen_laden()],
            "neu_dateien": sum(1 for _ in dateien_finden(ORDNER / "neu")) if (ORDNER / "neu").exists() else 0,
            "gespraech_dateien": len(list((ORDNER / "gespraeche").rglob("*.txt"))),
            "empfehlungen": wissen.empfehlungen(meta, wissen_daten, modelle, training.get("laeuft", False)),
            "werkzeuge": werkzeuge.liste(), "groessen": groessen,
            "letzte_messung": (wissen_daten.get("messungen") or [None])[-1],
            "lernen": dict(json_laden(ARBEIT / "lernen.json"), aktiv=lernen_aktiv()),
            "windows": os.name == "nt",
            "version": aktualisieren_version(),
            "updates_an": json_laden(ARBEIT / "einstellungen.json").get("updates", True),
            "ungelernt": bool(self.abdruck[1]) and self.abdruck[0] != json_laden(ARBEIT / "lernzustand.json").get("fingerabdruck"),
            "dateien_gesamt": self.abdruck[1],
            "hochgeladen": sum(1 for _ in dateien_finden(HOCHGELADEN)) if HOCHGELADEN.exists() else 0,
            "anpassungen": oberflaeche.laden()[0],
            "gemerkt_neu": max(0, gemerkt_anzahl() - json_laden(ARBEIT / "lernzustand.json").get("gemerkt_gelernt", 0)),
        }


APP: App = None
RUECKFRAGEN = {}   # id -> [threading.Event, Antwort]  (Werkzeuge mit BESTAETIGEN)


# ------------------------------------------------------------------ HTTP
def verlauf_lesen(modell_name, max_punkte=800):
    pfad = ARBEIT / "verlauf.jsonl"
    if not pfad.exists():
        return {"fehler": [], "val": []}
    fehler, val = [], []
    with open(pfad, encoding="utf-8") as f:
        for zeile in f:
            try:
                d = json.loads(zeile)
            except ValueError:
                continue
            if d.get("modell") != modell_name:
                continue
            (val if "val" in d else fehler).append([d["schritt"], d.get("val", d.get("fehler"))])
    # Bei einem Neustart des Modells nur den letzten durchgehenden Verlauf zeigen
    for liste in (fehler, val):
        for i in range(len(liste) - 1, 0, -1):
            if liste[i][0] < liste[i - 1][0]:
                del liste[:i]
                break
    if len(fehler) > max_punkte:
        schritt = len(fehler) / max_punkte
        fehler = [fehler[int(i * schritt)] for i in range(max_punkte)] + [fehler[-1]]
    return {"fehler": fehler, "val": val}


# ------------------------------------------------------------------ Chats (auf dem PC gespeichert, nicht im Browser)
CHATS_PFAD = ARBEIT / "chats.json"


# ------------------------------------------------------------------ Sicherung: dieselbe KI auf einem anderen PC
SICHERUNG_IMPORT = ARBEIT / "sicherung_import.zip"
SICHERUNG_TEILE = ["modelle/basis.pt", "modelle/chat.pt", "arbeit/tokenizer.json", "arbeit/meta.json",
                   "arbeit/wissen.json", "arbeit/lernzustand.json", "arbeit/verlauf.jsonl", "arbeit/chats.json",
                   "arbeit/einstellungen.json", "anpassungen.json"]
SICHERUNG_ORDNER = ["gespraeche/gemerkt", "arbeit/pruefung"]


def sicherung_dateien(mit_material):
    for rel in SICHERUNG_TEILE:
        if (ORDNER / rel).is_file():
            yield rel
    ordner = SICHERUNG_ORDNER + (["daten"] if mit_material else [])
    for o in ordner:
        for p in sorted((ORDNER / o).rglob("*")) if (ORDNER / o).exists() else []:
            if p.is_file() and not p.name.endswith(".teil"):
                yield p.relative_to(ORDNER).as_posix()


def sicherung_schreiben(ausgabe, mit_material):
    import zipfile
    with zipfile.ZipFile(ausgabe, "w", zipfile.ZIP_DEFLATED, compresslevel=1, allowZip64=True) as z:
        z.writestr("meine-ki-sicherung.json", json.dumps({"zeit": time.strftime("%Y-%m-%d %H:%M"),
                                                          "material": mit_material}))
        for rel in sicherung_dateien(mit_material):
            art = zipfile.ZIP_STORED if rel.endswith((".pt", ".bin")) else zipfile.ZIP_DEFLATED
            z.write(ORDNER / rel, rel, compress_type=art)


def sicherung_laden(pfad):
    """Übernimmt eine Sicherung: Gehirn, Wissen, Chats, Einstellungen (und Lernmaterial, falls dabei)."""
    import shutil
    import zipfile
    if APP.aufgaben.laeuft() or lernen_aktiv() or training_fremd_aktiv():
        raise ValueError("Sie lernt gerade. Halte das Lernen erst an.")
    with zipfile.ZipFile(pfad) as z:
        namen = z.namelist()
        if "meine-ki-sicherung.json" not in namen:
            raise ValueError("Das ist keine Sicherung von Meine KI.")
        erlaubt = set(SICHERUNG_TEILE)
        for name in namen:
            teile = Path(name).parts
            if name.endswith("/") or name == "meine-ki-sicherung.json":
                continue
            if ".." in teile or Path(name).is_absolute() or not (
                    name in erlaubt or any(name.startswith(o + "/") for o in SICHERUNG_ORDNER + ["daten"])):
                continue   # alles andere ignorieren (Sicherheit)
            ziel = ORDNER / name
            ziel.parent.mkdir(parents=True, exist_ok=True)
            tmp = ziel.with_name(ziel.name + ".teil")
            with z.open(name) as quelle, open(tmp, "wb") as f:
                shutil.copyfileobj(quelle, f, 1 << 20)
            os.replace(tmp, ziel)
    # Die vorbereiteten Lerndaten passen zum alten PC: beim nächsten "Jetzt lernen" neu einlesen
    for alt in ("train.bin", "val.bin", "chat.bin", "chat_maske.bin"):
        (ARBEIT / alt).unlink(missing_ok=True)
    zustand = json_laden(ARBEIT / "lernzustand.json")
    zustand.pop("fingerabdruck", None)
    json_speichern(ARBEIT / "lernzustand.json", zustand)
    APP.abdruck_neu.set()


def sicherer_pfad(name):
    """Pfad für hochgeladene Dateien: nur innerhalb von daten/hochgeladen."""
    teile = [t for t in re.split(r"[\\/]+", name) if t not in ("", ".", "..")]
    if not teile:
        raise ValueError("leerer Name")
    ziel = HOCHGELADEN.joinpath(*teile).resolve()
    if HOCHGELADEN.resolve() not in ziel.parents:
        raise ValueError("ungültiger Pfad")
    return ziel


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    erlaubte_hosts = set()
    alle_hosts = False

    def log_message(self, *a):
        pass

    # -- Schutz: nur Anfragen von dieser App selbst ---------------------------
    def _erlaubt(self):
        host = (self.headers.get("Host") or "").lower()
        if not self.alle_hosts and host not in self.erlaubte_hosts:
            return False   # schützt vor DNS-Rebinding
        herkunft = self.headers.get("Origin")
        if herkunft and urlparse(herkunft).netloc.lower() != host:
            return False   # eine fremde Webseite versucht, hier etwas auszulösen
        return True

    def _antwort(self, code, daten, typ="application/json; charset=utf-8"):
        roh = daten if isinstance(daten, bytes) else json.dumps(daten, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", typ)
        self.send_header("Content-Length", str(len(roh)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(roh)

    def _json_body(self):
        laenge = int(self.headers.get("Content-Length", 0))
        return json.loads(self.rfile.read(laenge) or b"{}") if laenge else {}

    def do_GET(self):
        if not self._erlaubt():
            return self._antwort(403, {"fehler": "nicht erlaubt"})
        url = urlparse(self.path)
        if url.path == "/ich_bin_meine_ki":
            return self._antwort(200, b"ja", "text/plain")
        if url.path == "/bereit.gif":   # für den Ladebildschirm: die App ist gestartet
            return self._antwort(200, base64.b64decode("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"), "image/gif")
        if url.path == "/api/status":
            return self._antwort(200, APP.status())
        if url.path == "/api/chats":
            return self._antwort(200, json_laden(CHATS_PFAD, {"chats": None}))
        if url.path == "/api/sicherung":
            mit = parse_qs(url.query).get("material", ["0"])[0] == "1"
            self.send_response(200)
            self.send_header("Content-Type", "application/zip")
            self.send_header("Content-Disposition",
                             f'attachment; filename="Meine-KI-Sicherung-{time.strftime("%Y-%m-%d")}.zip"')
            self.send_header("Connection", "close")
            self.end_headers()
            self.close_connection = True
            try:
                sicherung_schreiben(self.wfile, mit)
            except (BrokenPipeError, ConnectionResetError):
                pass
            return
        if url.path == "/api/wissen":
            return self._antwort(200, json_laden(wissen.WISSEN_PFAD, {"messungen": []}))
        if url.path == "/api/verlauf":
            name = parse_qs(url.query).get("modell", ["basis.pt"])[0]
            return self._antwort(200, verlauf_lesen(name))
        # Statische Dateien der Oberfläche
        datei = "index.html" if url.path in ("/", "") else unquote(url.path.lstrip("/"))
        pfad = (WEB / datei).resolve()
        if WEB.resolve() not in pfad.parents or not pfad.is_file():
            return self._antwort(404, {"fehler": "nicht gefunden"})
        typ = mimetypes.guess_type(pfad.name)[0] or "application/octet-stream"
        if typ.startswith("text/") or typ.endswith("javascript"):
            typ += "; charset=utf-8"
        return self._antwort(200, pfad.read_bytes(), typ)

    def do_PUT(self):
        if not self._erlaubt():
            return self._antwort(403, {"fehler": "nicht erlaubt"})
        url = urlparse(self.path)
        if url.path != "/api/hochladen":
            return self._antwort(404, {"fehler": "nicht gefunden"})
        q = parse_qs(url.query)
        try:
            ziel = SICHERUNG_IMPORT if q.get("ziel") == ["sicherung"] else sicherer_pfad(q["name"][0])
            versatz = int(q.get("versatz", ["0"])[0])
        except (KeyError, ValueError) as e:
            return self._antwort(400, {"fehler": str(e)})
        laenge = int(self.headers.get("Content-Length", 0))
        ziel.parent.mkdir(parents=True, exist_ok=True)
        teil = ziel.with_name(ziel.name + ".teil")
        with open(teil, "r+b" if versatz and teil.exists() else "wb") as f:
            f.seek(versatz)
            rest = laenge
            while rest:
                stueck = self.rfile.read(min(rest, 1 << 20))
                if not stueck:
                    break
                f.write(stueck)
                rest -= len(stueck)
        if q.get("fertig", ["0"])[0] == "1":
            teil.replace(ziel)
            if ziel != SICHERUNG_IMPORT:
                APP.abdruck_neu.set()
        return self._antwort(200, {"ok": True})

    def do_POST(self):
        if not self._erlaubt():
            return self._antwort(403, {"fehler": "nicht erlaubt"})
        pfad = urlparse(self.path).path
        try:
            daten = self._json_body()
        except ValueError:
            return self._antwort(400, {"fehler": "ungültige Daten"})

        if pfad == "/api/chat":
            return self._chat(daten)
        if pfad == "/api/merken":
            return self._antwort(200, merken(daten.get("zuege", [])))
        if pfad == "/api/quellen":
            liste = quellen_laden()
            q = str(Path(daten.get("pfad", "")).expanduser())
            if daten.get("aktion") == "hinzu":
                if not Path(q).is_dir():
                    return self._antwort(400, {"fehler": f"Ordner nicht gefunden: {q}"})
                q = str(Path(q).resolve())
                if q not in liste:
                    liste.append(q)
            elif daten.get("aktion") == "weg":
                liste = [x for x in liste if x != q]
            quellen_speichern(liste)
            return self._antwort(200, {"ok": True})
        if pfad == "/api/aufgabe":
            art = daten.get("art")
            if art not in Aufgaben.BEFEHLE:
                return self._antwort(400, {"fehler": "unbekannte Aufgabe"})
            zusatz = []
            o = daten.get("optionen", {})
            if o.get("groesse") in GROESSEN:
                zusatz += ["--groesse", o["groesse"]]
            if o.get("schritte"):
                zusatz += ["--schritte", str(int(o["schritte"]))]
            if o.get("weiter"):
                zusatz += ["--weiter"]
            if art == "gespraeche_aus_code":
                for q in quellen_laden():
                    zusatz += ["--quelle", q]
            fehler = APP.aufgaben.starten(art, zusatz)
            return self._antwort(409 if fehler else 200, {"fehler": fehler} if fehler else {"ok": True})
        if pfad == "/api/erlauben":
            r = RUECKFRAGEN.get(str(daten.get("id")))
            if r:
                r[1] = bool(daten.get("ja"))
                r[0].set()
            return self._antwort(200, {"ok": bool(r)})
        if pfad == "/api/stopp":
            return self._antwort(200, {"meldung": APP.aufgaben.stoppen()})
        if pfad == "/api/chats":
            chats = daten.get("chats")
            if not isinstance(chats, list):
                return self._antwort(400, {"fehler": "ungültig"})
            json_speichern(CHATS_PFAD, {"chats": chats[:500]})
            return self._antwort(200, {"ok": True})
        if pfad == "/api/sicherung_laden":
            try:
                sicherung_laden(SICHERUNG_IMPORT)
            except Exception as e:
                return self._antwort(400, {"fehler": str(e)})
            finally:
                SICHERUNG_IMPORT.unlink(missing_ok=True)
            return self._antwort(200, {"meldung": "Sicherung übernommen. Die App lädt neu."})
        if pfad == "/api/updates":
            import aktualisieren
            if "an" in daten:
                aktualisieren.einstellung_setzen(updates=bool(daten["an"]))
                return self._antwort(200, {"meldung": "Updates " + ("an." if daten["an"] else "aus.")})
            try:
                neu = aktualisieren.installieren(timeout=10)
            except Exception as e:
                return self._antwort(200, {"meldung": f"Update fehlgeschlagen: {e}"})
            if not neu:
                return self._antwort(200, {"meldung": "Alles aktuell."})
            python_neu = any(n.endswith(".py") for n in neu)
            return self._antwort(200, {"neu": neu, "neustart": python_neu, "meldung":
                                       "Update installiert." + (" Schließe die App und öffne sie neu, damit alles wirkt."
                                                                if python_neu else "")})
        if pfad == "/api/ordner_waehlen":
            return self._antwort(200, {"pfad": ordner_dialog()})
        if pfad == "/api/anpassung":
            if daten.get("befehl") == "zuruecksetzen":
                oberflaeche.zuruecksetzen()
                return self._antwort(200, {"meldung": "Aussehen zurückgesetzt."})
            return self._antwort(200, {"meldung": oberflaeche.ausfuehren(str(daten.get("befehl", "")))})
        if pfad == "/api/werkzeuge/neu_laden":
            werkzeuge.alle(neu_laden=True)
            return self._antwort(200, {"werkzeuge": werkzeuge.liste()})
        return self._antwort(404, {"fehler": "nicht gefunden"})

    def _chat(self, daten):
        g = APP.gehirn
        e = Einstellungen(temperatur=float(daten.get("temperatur", 0.7)), laenge=int(daten.get("laenge", 400)),
                          system=daten.get("system") or None)
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True

        def senden(ereignis):
            self.wfile.write((json.dumps(ereignis, ensure_ascii=False) + "\n").encode("utf-8"))
            self.wfile.flush()

        def erlauben(name, eingabe):
            # Die App fragt dich, bevor ein Werkzeug etwas an deinem PC tut
            rid = str(time.time_ns())
            RUECKFRAGEN[rid] = [threading.Event(), False]
            senden({"art": "frage", "id": rid, "name": name, "eingabe": eingabe})
            RUECKFRAGEN[rid][0].wait(timeout=300)
            return RUECKFRAGEN.pop(rid)[1]

        try:
            with g.sperre:   # immer nur eine Antwort gleichzeitig berechnen
                if not g.bereit(daten.get("modell")):
                    senden({"art": "text", "text": "Ich habe noch nichts gelernt. Füge mit der Büroklammer "
                                                   "Dateien hinzu und klicke dann unten auf „Jetzt lernen“."})
                    return senden({"art": "fertig", "neue_zuege": []})
                senden({"art": "modell", "name": g.pfad.name})
                chat = g.stand.get("modus") == "chat" and not daten.get("weiter")
                if chat:
                    verlauf = [(r, t) for r, t in daten.get("verlauf", []) if r in ("nutzer", "ki", "werkzeug", "ergebnis")]
                    ereignisse = antworten(g.modell, g.tok, verlauf, g.dev, e, erlauben)
                else:
                    text = daten.get("text") or (daten.get("verlauf") or [["", ""]])[-1][1]
                    ereignisse = weiterschreiben(g.modell, g.tok, text, g.dev, e)
                for ev in ereignisse:
                    senden(ev)
        except (BrokenPipeError, ConnectionResetError):
            pass


def merken(zuege):
    """Speichert ein (korrigiertes) Gespräch als Lernmaterial."""
    zuege = [(r, t) for r, t in zuege if r in ("nutzer", "ki", "werkzeug", "ergebnis") and str(t).strip()]
    if not any(r == "ki" for r, _ in zuege):
        return {"fehler": "Das Gespräch braucht mindestens eine Antwort der KI."}
    koepfe = {"nutzer": "Nutzer", "ki": "KI", "werkzeug": "Werkzeug", "ergebnis": "Ergebnis"}
    text = "\n".join(f"### {koepfe[r]}\n{str(t).strip()}" for r, t in zuege) + "\n"
    ordner = ORDNER / "gespraeche" / "gemerkt"
    ordner.mkdir(parents=True, exist_ok=True)
    (ordner / f"gemerkt_{time.strftime('%Y%m%d_%H%M%S')}.txt").write_text(text, encoding="utf-8")
    return {"ok": True, "meldung": "Gemerkt! Sie lernt es beim nächsten „Jetzt lernen“."}


def ordner_dialog():
    """Windows: echter Ordner-Auswahldialog (über PowerShell, ohne Zusatzprogramme)."""
    if os.name != "nt":
        return None
    skript = ("Add-Type -AssemblyName System.Windows.Forms;"
              "$f = New-Object System.Windows.Forms.FolderBrowserDialog;"
              "$f.Description = 'Ordner mit Lernmaterial wählen';"
              "$w = New-Object System.Windows.Forms.Form; $w.TopMost = $true;"
              "if ($f.ShowDialog($w) -eq 'OK') { [Console]::OutputEncoding = [Text.Encoding]::UTF8; $f.SelectedPath }")
    try:
        r = subprocess.run(["powershell", "-NoProfile", "-STA", "-Command", skript], capture_output=True,
                           timeout=600, creationflags=0x08000000)
        return r.stdout.decode("utf-8", errors="replace").strip() or None
    except (OSError, subprocess.SubprocessError):
        return None


def laeuft_schon(port):
    """Ist die App schon offen (zweiter Doppelklick)?"""
    import urllib.request
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/status", timeout=2) as r:
            return r.status == 200
    except OSError:
        return False


def vorbereiten(port=7860, netzwerk=False):
    """App-Zustand anlegen (ohne Server). desktop.py hängt den Handler an seinen schon laufenden Server."""
    global APP
    startdiagnose.schritt("Prüfe die Grafikkarte …")
    dev = geraet()
    startdiagnose.schritt("Fast fertig …")
    APP = App(dev)
    startdiagnose.fertig()
    Handler.erlaubte_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
    Handler.alle_hosts = netzwerk


def server_starten(port=7860, netzwerk=False):
    vorbereiten(port, netzwerk)
    try:
        server = ThreadingHTTPServer(("0.0.0.0" if netzwerk else "127.0.0.1", port), Handler)
    except OSError:
        if laeuft_schon(port):
            return None, f"http://127.0.0.1:{port}"   # schon offen: nur ein weiteres Fenster öffnen
        raise
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{port}"


def argumente():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=7860)
    ap.add_argument("--kein-browser", action="store_true", help="Browser nicht automatisch öffnen")
    ap.add_argument("--netzwerk", action="store_true",
                    help="Auch für andere Geräte im Heimnetz erreichbar (ohne Anmeldung, siehe README!)")
    args = ap.parse_args()
    return args


def main():
    args = argumente()
    import aktualisieren
    if aktualisieren.an():
        try:
            aktualisieren.installieren(timeout=4)
        except Exception as e:
            print("Update fehlgeschlagen:", e)
    if args.netzwerk:
        print("ACHTUNG: Jedes Gerät in deinem Netzwerk kann die KI jetzt ohne Anmeldung benutzen.\n"
              "Nur im eigenen, vertrauenswürdigen Heimnetz verwenden, nie in fremden WLANs.")
    server, url = server_starten(args.port, args.netzwerk)
    if server is None:
        print(f"Deine KI läuft schon: {url}")
        webbrowser.open(url)
        return
    print(f"Deine KI läuft: {url}   (Beenden mit Strg+C)")
    if not args.kein_browser:
        webbrowser.open(url)
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        server.shutdown()


if __name__ == "__main__":
    main()
