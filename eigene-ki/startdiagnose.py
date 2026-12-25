"""
Fehlersuche beim Start: zeigt auf dem Ladebildschirm, was gerade passiert und wie lange schon.

Hängt der Start, schreibt Python alle 30 Sekunden auf, an welcher Stelle im Programm es gerade
steckt (arbeit/start_haenger.log), und der Ladebildschirm zeigt das an. So sieht man genau,
woran es liegt, statt zu raten.
"""

import faulthandler
import sys
import threading
import time
from pathlib import Path

ORDNER = Path(__file__).resolve().parent
HAENGER = ORDNER / "arbeit" / "start_haenger.log"
_schritt = {"text": "", "beginn": time.time(), "fertig": False}
_datei = None


def _melden(text):
    """An den Ladebildschirm (desktop.py) weitergeben, falls er läuft."""
    m = sys.modules.get("__main__")
    if not hasattr(m, "start_status"):
        m = sys.modules.get("desktop", m)
    seite = getattr(m, "StartSeite", None)
    if seite is not None and getattr(seite, "zustand", {}).get("fehler"):
        _schritt["fertig"] = True   # ein Fehler wird angezeigt: nicht überschreiben
        return
    f = getattr(m, "start_status", None)
    if callable(f):
        f(text)
    else:
        print(text, flush=True)


def wo_haengt_es():
    """Die Stelle, an der das Hauptprogramm gerade steckt (aus dem letzten faulthandler-Abzug)."""
    try:
        zeilen = HAENGER.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return ""
    bloecke, aktuell = [], []
    for z in zeilen:
        if z.startswith(("Thread 0x", "Current thread 0x")):
            if aktuell:
                bloecke.append(aktuell)
            aktuell = []
        elif z.strip().startswith("File "):
            aktuell.append(z.strip())
    if aktuell:
        bloecke.append(aktuell)
    haupt = [b for b in bloecke if any(" in <module>" in f or " in main" in f for f in b)]
    if not haupt:
        return ""
    stellen = [f for f in haupt[-1] if "frozen importlib" not in f]
    return "\n".join(stellen[:5])


def _uhr():
    while not _schritt["fertig"]:
        sek = int(time.time() - _schritt["beginn"])
        text = f'{_schritt["text"]} ({sek} s)'
        if sek >= 40:
            text += ("\n\nDas dauert ungewöhnlich lange. Beim allerersten Start prüft Windows (Virenschutz) die "
                     "Rechen-Bibliothek, das kann ein paar Minuten dauern. Bitte noch warten.")
        stelle = wo_haengt_es() if sek >= 70 else ""
        if stelle:
            text += "\n\nGerade beschäftigt mit:\n" + stelle
        _melden(text)
        time.sleep(1)


def beginnen():
    global _datei
    HAENGER.parent.mkdir(exist_ok=True)
    _datei = open(HAENGER, "w", encoding="utf-8")
    faulthandler.dump_traceback_later(30, repeat=True, file=_datei)
    threading.Thread(target=_uhr, daemon=True).start()


def schritt(text):
    _schritt["text"] = text
    _schritt["beginn"] = time.time()
    _melden(text)
    print(time.strftime("%H:%M:%S"), text, flush=True)


def fertig():
    _schritt["fertig"] = True
    faulthandler.cancel_dump_traceback_later()
