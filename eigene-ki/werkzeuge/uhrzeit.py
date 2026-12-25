"""Beispiel-Werkzeug: aktuelles Datum und Uhrzeit vom eigenen PC."""
from datetime import datetime

NAME = "uhrzeit"
BESCHREIBUNG = "Gibt das aktuelle Datum und die Uhrzeit deines PCs zurück."
BEISPIEL = ""
BESTAETIGEN = False

TAGE = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"]


def ausfuehren(eingabe):
    jetzt = datetime.now()
    return f"{TAGE[jetzt.weekday()]}, {jetzt:%d.%m.%Y %H:%M:%S}"


def uebungen(anzahl, zufall):
    """Übungsgespräche: zeigt der KI, wie sie dieses Werkzeug benutzt."""
    from datetime import datetime, timedelta
    fragen = ["Wie spät ist es?", "Welcher Tag ist heute?", "Was ist das heutige Datum?",
              "Wie viel Uhr haben wir?", "Welches Datum haben wir heute?", "What time is it?"]
    for _ in range(anzahl):
        t = datetime(2026, 1, 1) + timedelta(minutes=zufall.randint(0, 3 * 365 * 24 * 60))
        ergebnis = f"{TAGE[t.weekday()]}, {t:%d.%m.%Y %H:%M:%S}"
        frage = zufall.choice(fragen)
        if "Uhr" in frage or "spät" in frage or "time" in frage:
            antwort = f"Es ist {t:%H:%M} Uhr."
        else:
            antwort = f"Heute ist {TAGE[t.weekday()]}, der {t:%d.%m.%Y}."
        yield [("nutzer", frage), ("werkzeug", NAME), ("ergebnis", ergebnis), ("ki", antwort)]
