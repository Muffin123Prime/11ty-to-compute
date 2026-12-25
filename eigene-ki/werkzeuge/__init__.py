"""
Werkzeuge: Fähigkeiten, die die KI benutzen kann (wie bei Claude oder ChatGPT).

Jede Datei in diesem Ordner ist ein Werkzeug. Sie braucht:

    NAME = "uhrzeit"                  # so ruft die KI es auf
    BESCHREIBUNG = "Gibt Datum und Uhrzeit zurück."
    BEISPIEL = ""                     # Beispiel-Eingabe (für Lerngespräche)
    BESTAETIGEN = False               # True = du musst jeden Aufruf erst erlauben
    def ausfuehren(eingabe: str) -> str: ...
    def uebungen(anzahl, zufall): ...  # optional: Übungsgespräche, aus denen die KI
                                       # lernt, das Werkzeug zu benutzen

So ruft die KI ein Werkzeug auf (das lernt sie aus Gesprächen mit "### Werkzeug"):

    <|werkzeug|>name
    eingabe<|ende|>

Das Programm führt es aus und gibt ihr das Ergebnis:

    <|ergebnis|>...<|ende|>

Danach schreibt sie ihre Antwort. Neue Werkzeuge (PC steuern, Browser, Dateien ...)
sind einfach neue Dateien hier. Am Modell muss dafür nichts geändert werden.
Die KI muss nur mit Beispielgesprächen lernen, wann sie welches Werkzeug benutzt.

Werkzeuge, die etwas an deinem PC verändern, sollten BESTAETIGEN = True haben.
"""

import importlib
import pkgutil
import traceback

_cache = None


def alle(neu_laden=False):
    global _cache
    if _cache is not None and not neu_laden:
        return _cache
    gefunden = {}
    for info in pkgutil.iter_modules(__path__):
        if info.name.startswith("_"):
            continue
        try:
            m = importlib.import_module(f"{__name__}.{info.name}")
            if neu_laden:
                m = importlib.reload(m)
            gefunden[m.NAME] = m
        except Exception:
            print(f"Werkzeug {info.name} konnte nicht geladen werden:\n{traceback.format_exc()}")
    _cache = gefunden
    return gefunden


def ausfuehren(name, eingabe):
    w = alle().get(name)
    if w is None:
        return f"Unbekanntes Werkzeug: {name}"
    try:
        return str(w.ausfuehren(eingabe))[:4000]
    except Exception as e:
        return f"Fehler: {e}"


def liste():
    return [{"name": w.NAME, "beschreibung": w.BESCHREIBUNG, "beispiel": getattr(w, "BEISPIEL", ""),
             "bestaetigen": bool(getattr(w, "BESTAETIGEN", False))} for w in alle().values()]
