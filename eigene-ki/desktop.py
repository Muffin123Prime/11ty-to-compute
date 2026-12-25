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

import os
import shutil
import subprocess
import sys
import tempfile
import time
import webbrowser
from pathlib import Path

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
    """Öffnet sofort ein App-Fenster (Edge/Chrome ohne Adressleiste) mit Ladebildschirm."""
    programm = browser_programm()
    if not programm:
        return None
    # Eigenes Profil: das Fenster ist von deinem normalen Browser getrennt, und
    # wir merken, wann es geschlossen wird.
    profil = Path(tempfile.gettempdir()) / "meine-ki-fenster"
    laden = (ORDNER / "web" / "laden.html").as_uri() + "?ziel=" + url + "/"
    return subprocess.Popen([programm, f"--app={laden}", f"--user-data-dir={profil}", "--no-first-run",
                             "--no-default-browser-check", "--window-size=1280,860"])


def main():
    url = "http://127.0.0.1:7860"
    fenster = None
    try:
        import webview  # noqa: F401  (pywebview vorhanden: eigenes Fenster nach dem Start)
    except ImportError:
        fenster = app_fenster_oeffnen(url)   # sofort sichtbar, lädt dann die App
    import app   # lädt PyTorch, das dauert ein paar Sekunden
    server, url = app.server_starten()
    try:
        if fenster is None and not mit_pywebview(url):
            webbrowser.open(url)
            print(f"Im Browser geöffnet: {url}  (Beenden mit Strg+C)")
            while True:
                time.sleep(3600)
        elif fenster is not None:
            fenster.wait()
    except KeyboardInterrupt:
        pass
    finally:
        if server:
            server.shutdown()


if __name__ == "__main__":
    main()
