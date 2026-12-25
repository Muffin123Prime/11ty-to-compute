"""
Deine KI als Desktop-App: eigenes Fenster, kein Browser nötig.

  python desktop.py

So wird das Fenster geöffnet, in dieser Reihenfolge:
  1. pywebview (falls installiert: pip install pywebview), echtes App-Fenster
     mit Ordner-Auswahldialog. Unter Windows nutzt es das eingebaute Edge WebView2.
  2. Edge oder Chrome im App-Modus (Fenster ohne Adressleiste)
  3. der normale Browser

Schließt du das Fenster, beendet sich die App. Ein laufendes Training läuft
als eigener Prozess weiter, bis es fertig ist oder du es stoppst.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ORDNER = Path(__file__).resolve().parent
TITEL = "Meine KI"


def mit_pywebview(url):
    try:
        import webview
    except ImportError:
        return False

    class Bruecke:
        """Funktionen, die die Oberfläche in der Desktop-App zusätzlich aufrufen kann."""

        def ordner_waehlen(self):
            fenster = webview.windows[0]
            art = getattr(getattr(webview, "FileDialog", None), "FOLDER", None) or webview.FOLDER_DIALOG
            erg = fenster.create_file_dialog(art)
            return erg[0] if erg else None

    webview.create_window(TITEL, url, js_api=Bruecke(), width=1280, height=860, min_size=(800, 560))
    webview.start()
    return True


def browser_programm():
    kandidaten = []
    if os.name == "nt":
        for basis in (os.environ.get("PROGRAMFILES(X86)", ""), os.environ.get("PROGRAMFILES", ""),
                      os.environ.get("LOCALAPPDATA", "")):
            kandidaten += [Path(basis) / "Microsoft/Edge/Application/msedge.exe",
                           Path(basis) / "Google/Chrome/Application/chrome.exe"]
    elif sys.platform == "darwin":
        kandidaten += [Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
                       Path("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge")]
    for name in ("microsoft-edge", "google-chrome", "chromium", "chromium-browser"):
        p = shutil.which(name)
        if p:
            kandidaten.append(Path(p))
    return next((str(k) for k in kandidaten if k.exists()), None)


def app_fenster_oeffnen(url):
    """Öffnet ein App-Fenster (Edge/Chrome ohne Adressleiste)."""
    programm = browser_programm()
    if not programm:
        return None
    # Eigenes Profil: das Fenster ist von deinem normalen Browser getrennt, und
    # wir merken, wann es geschlossen wird.
    profil = Path(tempfile.gettempdir()) / "meine-ki-fenster"
    return subprocess.Popen([programm, f"--app={url}/", f"--user-data-dir={profil}", "--no-first-run",
                             "--no-default-browser-check", "--disable-features=Translate", "--window-size=1280,860"])


LETZTER_KONTAKT = [time.time()]


def kontakt():
    LETZTER_KONTAKT[0] = time.time()


class StartSeite(BaseHTTPRequestHandler):
    """Antwortet sofort, solange die App noch lädt: Ladebildschirm und was gerade passiert.
    Sobald alles geladen ist, übernimmt der richtige App-Server (gleiche Adresse, gleicher Port)."""
    zustand = {"text": "Wird gestartet …", "fehler": False}
    protocol_version = "HTTP/1.1"

    def _senden(self, code, roh, typ):
        self.send_response(code)
        self.send_header("Content-Type", typ)
        self.send_header("Content-Length", str(len(roh)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(roh)

    def do_GET(self):
        kontakt()
        pfad = urlparse(self.path).path
        if pfad == "/ich_bin_meine_ki":
            return self._senden(200, b"ja", "text/plain")
        if pfad == "/start_status":
            return self._senden(200, json.dumps(self.zustand, ensure_ascii=False).encode("utf-8"),
                                "application/json; charset=utf-8")
        if pfad in ("/", "/index.html"):
            return self._senden(200, (ORDNER / "web" / "laden.html").read_bytes(), "text/html; charset=utf-8")
        return self._senden(503, b"startet noch", "text/plain")

    def do_POST(self):
        return self._senden(503, b'{"fehler": "startet noch"}', "application/json")

    def log_message(self, *args):
        pass


def start_status(text, fehler=False):
    StartSeite.zustand = {"text": text, "fehler": fehler}


def antwortet(port, pfad):
    import urllib.request
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}{pfad}", timeout=2) as r:
            return r.status == 200
    except OSError:
        return False


def port_waehlen():
    """Freien Port finden. Läuft die App schon, deren Port nehmen (zweiter Doppelklick).
    Ein Port, auf dem etwas anderes läuft (z. B. eine alte Version), wird übersprungen."""
    import socket
    for port in range(7860, 7870):
        if antwortet(port, "/ich_bin_meine_ki"):
            return port, True
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", port))
                return port, False
            except OSError:
                continue
    raise SystemExit("Kein freier Port zwischen 7860 und 7869.")


def warten_bis_niemand_mehr_da(app, ruhe=300):
    """Beendet die App, wenn 5 Minuten lang kein Fenster mehr da war und sie nichts zu tun hat.
    (Versteckte/minimierte Fenster melden sich seltener, darum die großzügige Zeit.)"""
    while True:
        time.sleep(5)
        try:
            beschaeftigt = app.lernen_aktiv() or app.APP.aufgaben.zustand().get("laeuft")
        except Exception:
            beschaeftigt = False
        if beschaeftigt:
            kontakt()
        elif time.time() - LETZTER_KONTAKT[0] > ruhe:
            print(time.strftime("%H:%M:%S"), "Kein Fenster mehr offen, beende.")
            return


def updates_holen(hoechstens=10):
    """Neue Programmversion holen, aber nie länger als ein paar Sekunden warten (langsames Netz, kein Netz)."""
    try:
        import aktualisieren
        if not aktualisieren.an():
            return
    except Exception as e:
        print("Updates nicht möglich:", e)
        return
    start_status("Suche nach Updates …")

    def holen():
        try:
            neu = aktualisieren.installieren(timeout=4, melden=start_status)
            print("Update:", neu or "alles aktuell")
        except Exception as e:
            print("Update fehlgeschlagen:", e)

    t = threading.Thread(target=holen, daemon=True)
    t.start()
    t.join(hoechstens)
    if t.is_alive():
        print("Update dauert zu lange, starte ohne.")


def main():
    (ORDNER / "arbeit").mkdir(exist_ok=True)
    if sys.stdout is None:   # pythonw (Doppelklick): Ausgaben und Fehler in eine Datei
        sys.stdout = sys.stderr = open(ORDNER / "arbeit" / "start.log", "w", encoding="utf-8", buffering=1)
    print(time.strftime("%Y-%m-%d %H:%M:%S"), "Start", sys.version, sys.executable)
    port, schon_offen = port_waehlen()
    url = f"http://127.0.0.1:{port}"
    try:
        import webview  # noqa: F401
        mit_webview = True
    except ImportError:
        mit_webview = False
    if schon_offen:
        if not (mit_webview and mit_pywebview(url)) and not app_fenster_oeffnen(url):
            webbrowser.open(url)
        return

    server = ThreadingHTTPServer(("127.0.0.1", port), StartSeite)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    fenster = None if mit_webview else app_fenster_oeffnen(url)   # sofort sichtbar: Ladebildschirm
    try:
        updates_holen()
        start_status("Lädt das Gehirn …")
        import app   # lädt PyTorch, das dauert ein paar Sekunden
        app.vorbereiten(port)
        class MitKontakt(app.Handler):
            def handle_one_request(self):
                kontakt()
                super().handle_one_request()

        server.RequestHandlerClass = MitKontakt   # ab jetzt antwortet die richtige App
        start_status("Bereit")
        if mit_webview:
            mit_pywebview(url)
        else:
            if fenster is None:
                webbrowser.open(url)
                print(f"Im Browser geöffnet: {url}  (Beenden mit Strg+C)")
            # Nicht auf das Edge-Programm warten: Läuft Edge schon (auch unsichtbar im Hintergrund),
            # kehrt es sofort zurück, obwohl das Fenster offen ist. Stattdessen läuft die App,
            # solange ein Fenster sich meldet (alle 15 s) oder sie gerade lernt.
            warten_bis_niemand_mehr_da(app)
    except KeyboardInterrupt:
        pass
    except Exception:
        fehler = traceback.format_exc()
        print(fehler)
        start_status(fehler[-2000:], fehler=True)
        try:
            import startdiagnose
            startdiagnose.fertig()
        except Exception:
            pass
        time.sleep(600)   # Fehler 10 Minuten lang im Fenster anzeigen
    finally:
        server.shutdown()


if __name__ == "__main__":
    main()
