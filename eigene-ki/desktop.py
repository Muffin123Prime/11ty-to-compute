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

import app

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


def mit_app_modus(url):
    programm = browser_programm()
    if not programm:
        return False
    # Eigenes Profil: das Fenster ist von deinem normalen Browser getrennt, und
    # wir merken, wann es geschlossen wird.
    profil = Path(tempfile.gettempdir()) / "meine-ki-fenster"
    p = subprocess.Popen([programm, f"--app={url}", f"--user-data-dir={profil}", "--no-first-run",
                          "--window-size=1280,860"])
    p.wait()
    return True


def main():
    server, url = app.server_starten()
    time.sleep(0.3)
    try:
        if not (mit_pywebview(url) or mit_app_modus(url)):
            webbrowser.open(url)
            print(f"Im Browser geöffnet: {url}  (Beenden mit Strg+C)")
            while True:
                time.sleep(3600)
    except KeyboardInterrupt:
        pass
    finally:
        server.shutdown()


if __name__ == "__main__":
    main()
