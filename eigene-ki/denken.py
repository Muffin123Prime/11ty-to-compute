"""
Der Antwort-Ablauf der KI, gemeinsam genutzt von App und Terminal-Chat.

Ablauf im Gesprächsmodus:
  1. Die KI sieht den bisherigen Verlauf.
  2. Sie entscheidet selbst: antworten (<|ki|>) oder Werkzeug benutzen (<|werkzeug|>).
  3. Bei einem Werkzeug: Programm führt es aus, Ergebnis geht zurück an die KI, weiter bei 2.
  4. Antwort fertig, sobald sie <|ende|> schreibt.
"""

import torch

import werkzeuge
from gemeinsam import chat_prompt

MAX_WERKZEUG_RUNDEN = 5


class Einstellungen:
    def __init__(self, temperatur=0.7, top_k=50, top_p=0.95, laenge=400, system=None):
        self.temperatur, self.top_k, self.top_p = temperatur, top_k, top_p
        self.laenge, self.system = laenge, system


def _platz(modell, laenge):
    return max(modell.k.kontext // 2, modell.k.kontext - laenge)


def _schreiben(modell, tok, ids, dev, e, streamen=True):
    """Erzeugt Tokens bis <|ende|>. Liefert Text-Stücke, am Schluss (None, ganzer_text, ids)."""
    sonder = set(tok.sonder.values())   # jedes Sonderzeichen (<|ende|>, <|ki|> ...) beendet den Abschnitt
    x = torch.tensor([ids[-_platz(modell, e.laenge):]], dtype=torch.long, device=next(modell.parameters()).device)
    neu, gesendet = [], ""
    for t in modell.erzeugen(x, max_neu=e.laenge, temperatur=e.temperatur, top_k=e.top_k,
                             top_p=e.top_p, stopp_ids=sonder):
        if t in sonder:
            break
        neu.append(t)
        if streamen:
            text = tok.dekodieren(neu)
            if not text.endswith("\ufffd"):   # halbe Umlaute abwarten
                yield text[len(gesendet):], None
                gesendet = text
    text = tok.dekodieren(neu)
    if streamen and len(text) > len(gesendet):
        yield text[len(gesendet):], None
    yield None, (text, neu)


@torch.no_grad()
def weiterschreiben(modell, tok, text, dev, e):
    for stueck, fertig in _schreiben(modell, tok, tok.kodieren(text), dev, e):
        if stueck:
            yield {"art": "text", "text": stueck}
    yield {"art": "fertig"}


@torch.no_grad()
def antworten(modell, tok, verlauf, dev, e, erlauben=None):
    """
    verlauf: Liste von (rolle, text). Liefert Ereignisse:
      {"art": "text", "text": ...}                      Teil der Antwort
      {"art": "werkzeug", "name", "eingabe", "ergebnis"} Werkzeug wurde benutzt
      {"art": "fertig", "neue_zuege": [...]}            alles, was die KI beigetragen hat
    erlauben(name, eingabe) -> bool wird bei Werkzeugen mit BESTAETIGEN gefragt.
    """
    ids = chat_prompt(tok, verlauf, e.system)
    ki_id, wz_id = tok.sonder["<|ki|>"], tok.sonder["<|werkzeug|>"]
    ende = tok.sonder["<|ende|>"]
    ergebnis_id = tok.sonder["<|ergebnis|>"]
    alle_wz = werkzeuge.alle()
    neue_zuege = []

    for runde in range(MAX_WERKZEUG_RUNDEN + 1):
        # Die KI entscheidet: antworten oder Werkzeug? Nur diese zwei Möglichkeiten zählen.
        marker = ki_id
        if alle_wz and runde < MAX_WERKZEUG_RUNDEN:
            x = torch.tensor([ids[-_platz(modell, e.laenge):]], dtype=torch.long,
                             device=next(modell.parameters()).device)
            logits, _ = modell(x)
            if logits[0, -1, wz_id] > logits[0, -1, ki_id]:
                marker = wz_id
        ids = ids + [marker]

        if marker == ki_id:
            text = ""
            for stueck, fertig in _schreiben(modell, tok, ids, dev, e):
                if stueck:
                    yield {"art": "text", "text": stueck}
                if fertig:
                    text, neu = fertig
            neue_zuege.append(("ki", text.strip()))
            break

        # Werkzeug-Aufruf: erste Zeile = Name, Rest = Eingabe
        aufruf = ""
        for stueck, fertig in _schreiben(modell, tok, ids, dev, e, streamen=False):
            if fertig:
                aufruf, neu = fertig
        ids = ids + neu + [ende]
        aufruf = aufruf.replace("\ufffd", "")   # kaputte Zeichen nicht an Werkzeuge geben
        name, _, eingabe = aufruf.strip().partition("\n")
        name, eingabe = name.strip(), eingabe.strip()
        w = alle_wz.get(name)
        if w is None:
            ergebnis = f"Unbekanntes Werkzeug: {name}"
        elif getattr(w, "BESTAETIGEN", False) and not (erlauben and erlauben(name, eingabe)):
            ergebnis = "Vom Nutzer nicht erlaubt."
        else:
            ergebnis = werkzeuge.ausfuehren(name, eingabe)
        yield {"art": "werkzeug", "name": name, "eingabe": eingabe, "ergebnis": ergebnis}
        neue_zuege += [("werkzeug", aufruf.strip()), ("ergebnis", ergebnis)]
        ids = ids + [ergebnis_id] + tok.kodieren(ergebnis) + [ende]

    yield {"art": "fertig", "neue_zuege": neue_zuege}
