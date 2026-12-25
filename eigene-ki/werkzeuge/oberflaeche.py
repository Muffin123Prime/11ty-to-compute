"""
Werkzeug: Die KI ändert ihre eigene App.

Befehle (eine Zeile, die die KI als Eingabe schreibt):
    knopf <Beschriftung>                 Knopf unter dem Eingabefeld, schickt die Beschriftung als Nachricht
    knopf <Beschriftung> | <Nachricht>   Knopf, der eine andere Nachricht schickt
    knopf_weg <Beschriftung>             Knopf entfernen
    farbe <Farbe>                        Hauptfarbe (blau, grün, rot, lila, orange, pink, türkis, gelb, grau oder #rrggbb)
    modus hell | dunkel | automatisch    helles oder dunkles Aussehen
    titel <Text>                         Name der App oben links
    schrift größer | kleiner | normal    Schriftgröße
    rückgängig                           letzte Änderung zurücknehmen

Alle Änderungen landen in anpassungen.json. Jede Änderung kann rückgängig gemacht werden,
und "Zurücksetzen" in den Einstellungen stellt den Ursprung wieder her.
"""

import json
import re
from pathlib import Path

NAME = "oberflaeche"
BESCHREIBUNG = "Ändert die eigene App: Knöpfe hinzufügen/entfernen, Farbe, hell/dunkel, Titel, Schriftgröße, rückgängig."
BEISPIEL = "knopf Witz erzählen"
BESTAETIGEN = False   # harmlos und jederzeit rückgängig zu machen

PFAD = Path(__file__).resolve().parent.parent / "anpassungen.json"
FARBEN = {"blau": "#257de0", "grün": "#0a9a3c", "gruen": "#0a9a3c", "rot": "#dc3c3d", "lila": "#6a4ce2",
          "violett": "#6a4ce2", "orange": "#f47230", "pink": "#e24d8b", "rosa": "#e24d8b", "türkis": "#00a888",
          "tuerkis": "#00a888", "gelb": "#d28e05", "grau": "#666666", "schwarz": "#191919"}
STANDARD = {"knoepfe": [], "farbe": None, "modus": "automatisch", "titel": "Meine KI", "schrift": 1.0}


def laden():
    try:
        daten = json.loads(PFAD.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        daten = {}
    stand = dict(STANDARD, **daten.get("stand", {}))
    return stand, daten.get("verlauf", [])


def _speichern(stand, verlauf):
    PFAD.write_text(json.dumps({"stand": stand, "verlauf": verlauf[-50:]}, ensure_ascii=False, indent=2),
                    encoding="utf-8")


def zuruecksetzen():
    stand, verlauf = laden()
    _speichern(dict(STANDARD), verlauf + [stand])


def ausfuehren(eingabe):
    zeile = eingabe.strip().splitlines()[0].strip() if eingabe.strip() else ""
    befehl, _, rest = zeile.partition(" ")
    befehl, rest = befehl.lower().replace("ä", "ae").replace("ü", "ue").replace("ö", "oe"), rest.strip()
    stand, verlauf = laden()
    alt = json.loads(json.dumps(stand))

    if befehl == "rueckgaengig":
        if not verlauf:
            return "Es gibt nichts rückgängig zu machen."
        _speichern(verlauf[-1], verlauf[:-1])
        return "Letzte Änderung rückgängig gemacht."
    if befehl == "knopf":
        text, _, nachricht = rest.partition("|")
        text, nachricht = text.strip()[:40], (nachricht.strip() or text.strip())[:500]
        if not re.search(r"[A-Za-zÄÖÜäöüß0-9]", text):
            return "Fehler: Der Knopf braucht eine Beschriftung."
        if any(k["text"].lower() == text.lower() for k in stand["knoepfe"]):
            return f"Den Knopf „{text}“ gibt es schon."
        if len(stand["knoepfe"]) >= 12:
            return "Fehler: Es gibt schon 12 Knöpfe. Entferne erst einen."
        stand["knoepfe"].append({"text": text, "nachricht": nachricht})
        meldung = f"Knopf „{text}“ hinzugefügt."
    elif befehl == "knopf_weg":
        vorher = len(stand["knoepfe"])
        stand["knoepfe"] = [k for k in stand["knoepfe"] if k["text"].lower() != rest.lower()]
        if len(stand["knoepfe"]) == vorher:
            return f"Einen Knopf „{rest}“ gibt es nicht."
        meldung = f"Knopf „{rest}“ entfernt."
    elif befehl == "farbe":
        wert = FARBEN.get(rest.lower(), rest if re.fullmatch(r"#[0-9a-fA-F]{6}", rest) else None)
        if not wert:
            return f"Fehler: Unbekannte Farbe „{rest}“. Möglich: {', '.join(sorted(set(FARBEN) - {'gruen', 'tuerkis'}))}."
        stand["farbe"] = wert
        meldung = f"Farbe ist jetzt {rest}."
    elif befehl == "modus":
        if rest.lower() not in ("hell", "dunkel", "automatisch"):
            return "Fehler: Modus muss hell, dunkel oder automatisch sein."
        stand["modus"] = rest.lower()
        meldung = f"Aussehen ist jetzt {rest.lower()}."
    elif befehl == "titel":
        if not rest:
            return "Fehler: Der Titel ist leer."
        stand["titel"] = rest[:40]
        meldung = f"Titel ist jetzt „{rest[:40]}“."
    elif befehl == "schrift":
        r = rest.lower()
        stand["schrift"] = 1.0 if r == "normal" else round(min(1.5, max(0.8, stand["schrift"] + (
            0.1 if r.startswith(("gr", "gro")) else -0.1 if r.startswith("kl") else 0))), 2)
        meldung = f"Schriftgröße ist jetzt {round(stand['schrift'] * 100)} %."
    else:
        return f"Fehler: Unbekannter Befehl „{befehl}“."
    _speichern(stand, verlauf + [alt])
    return meldung


# ---------------------------------------------------------------- Übungen
_KNOPF_NAMEN = ["Witz erzählen", "Zusammenfassen", "Code erklären", "Übersetzen", "Hilfe", "Neue Idee",
                "Python-Beispiel", "Kurz antworten", "Weiter", "Erkläre einfacher", "Fehler suchen",
                "Uhrzeit", "Rechnen", "Gedicht", "Liste machen", "Beispiel zeigen", "Zusammenfassung",
                "Was kannst du", "Test", "Start", "Notiz", "Tipp des Tages", "Englisch", "Fakten"]


def uebungen(anzahl, zufall):
    """Übungsgespräche: zeigt der KI, wie sie ihre App ändert."""
    def gespraech(frage, eingabe, antwort):
        return [("nutzer", frage), ("werkzeug", f"{NAME}\n{eingabe}"), ("ergebnis", _simuliert(eingabe)),
                ("ki", antwort)]

    farben = ["blau", "grün", "rot", "lila", "orange", "pink", "türkis", "gelb", "grau"]
    for _ in range(anzahl):
        art = zufall.random()
        if art < 0.35:
            k = zufall.choice(_KNOPF_NAMEN)
            frage = zufall.choice([f"Füg unten einen Button „{k}“ hinzu.", f"Mach einen Knopf {k}.",
                                   f"Füge einen Button hinzu, der „{k}“ heißt.", f"Ich hätte gern einen Knopf für {k}.",
                                   f"Bau unten einen Button {k} ein.", f"Add a button {k}."])
            yield gespraech(frage, f"knopf {k}", f"Erledigt. Unten gibt es jetzt den Knopf „{k}“.")
        elif art < 0.45:
            k = zufall.choice(_KNOPF_NAMEN)
            frage = zufall.choice([f"Entferne den Knopf {k}.", f"Mach den Button „{k}“ weg.", f"Lösch den Knopf {k}."])
            yield gespraech(frage, f"knopf_weg {k}", f"Der Knopf „{k}“ ist weg.")
        elif art < 0.65:
            f = zufall.choice(farben)
            frage = zufall.choice([f"Mach die App {f}.", f"Ändere die Farbe auf {f}.", f"Ich will {f} als Farbe.",
                                   f"Färb alles {f}.", f"Kannst du die Hauptfarbe {f} machen?"])
            yield gespraech(frage, f"farbe {f}", f"Fertig, die Farbe ist jetzt {f}.")
        elif art < 0.75:
            m = zufall.choice(["hell", "dunkel"])
            frage = zufall.choice([f"Mach die App {m}.", f"Schalte auf {m}en Modus.", f"Ich will einen {m}en Hintergrund.",
                                   "Dark Mode bitte." if m == "dunkel" else "Light Mode bitte."])
            yield gespraech(frage, f"modus {m}", f"Erledigt, die App ist jetzt {m}.")
        elif art < 0.83:
            t = zufall.choice(["Max", "Jarvis", "Nova", "Mein Helfer", "Kumpel", "Orion", "Luna", "Atlas", "Kiwi"])
            frage = zufall.choice([f"Nenn dich ab jetzt {t}.", f"Ändere den Titel der App auf {t}.", f"Die App soll {t} heißen."])
            yield gespraech(frage, f"titel {t}", f"Okay, oben steht jetzt „{t}“.")
        elif art < 0.93:
            g = zufall.choice(["größer", "kleiner"])
            frage = zufall.choice([f"Mach die Schrift {g}.", f"Schrift {g} bitte.", f"Die Buchstaben sollen {g} sein."])
            yield gespraech(frage, f"schrift {g}", f"Die Schrift ist jetzt {g}.")
        else:
            frage = zufall.choice(["Mach das rückgängig.", "Nimm die letzte Änderung zurück.", "Rückgängig bitte.", "Undo."])
            yield gespraech(frage, "rückgängig", "Ich habe die letzte Änderung zurückgenommen.")


def _simuliert(eingabe):
    """Ergebnis-Text für Übungen, ohne die echte App zu verändern."""
    befehl, _, rest = eingabe.partition(" ")
    return {"knopf": f"Knopf „{rest}“ hinzugefügt.", "knopf_weg": f"Knopf „{rest}“ entfernt.",
            "farbe": f"Farbe ist jetzt {rest}.", "modus": f"Aussehen ist jetzt {rest}.",
            "titel": f"Titel ist jetzt „{rest}“.", "schrift": "Schriftgröße geändert.",
            "rückgängig": "Letzte Änderung rückgängig gemacht."}.get(befehl, "Erledigt.")
