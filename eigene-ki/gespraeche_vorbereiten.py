"""
Schritt 3: Gespräche vorbereiten (damit die KI antworten statt nur weiterschreiben lernt).

Lege .txt-Dateien in den Ordner gespraeche/ in diesem Format:

    ### Nutzer
    Wie schreibe ich eine Schleife in Python?
    ### KI
    Mit for:

        for i in range(5):
            print(i)
    ===
    ### Nutzer
    Nächste Frage ...
    ### KI
    Nächste Antwort ...

"===" trennt Gespräche. Ein Gespräch darf mehrere Nutzer/KI-Wechsel haben.

Werkzeuge benutzen lernt sie so (erste Zeile = Werkzeugname, danach die Eingabe):

    ### Nutzer
    Was ist 17 mal 23?
    ### Werkzeug
    rechnen
    17*23
    ### Ergebnis
    391
    ### KI
    17 mal 23 ist 391.

Die KI lernt dabei NUR ihre eigenen Teile (KI und Werkzeug). Fragen und Ergebnisse
sieht sie, muss sie aber nicht selbst schreiben können.
"""

import argparse
from pathlib import Path

import numpy as np

from gemeinsam import ARBEIT, MARKER, ORDNER, gespraech_kodieren, meta_laden, meta_speichern, token_typ, tokenizer_laden

ROLLEN = {r: r for r in MARKER}


def gespraeche_lesen(text):
    for block in text.split("\n===\n"):
        zuege, rolle, zeilen = [], None, []
        for zeile in block.strip().splitlines():
            kopf = zeile.strip().lower()
            if kopf.startswith("### ") and kopf[4:].strip() in ROLLEN:
                if rolle:
                    zuege.append((rolle, "\n".join(zeilen).strip()))
                rolle, zeilen = ROLLEN[kopf[4:].strip()], []
            else:
                zeilen.append(zeile)
        if rolle:
            zuege.append((rolle, "\n".join(zeilen).strip()))
        if any(r == "ki" for r, _ in zuege):
            yield zuege


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--quelle", default=str(ORDNER / "gespraeche"))
    args = ap.parse_args()

    tok = tokenizer_laden()
    typ = token_typ(tok.vocab_size)

    ids, maske, anzahl = [], [], 0
    for datei in sorted(Path(args.quelle).rglob("*.txt")):
        for gespraech in gespraeche_lesen(datei.read_text(encoding="utf-8")):
            anzahl += 1
            g_ids, g_maske = gespraech_kodieren(tok, gespraech)
            ids += g_ids
            maske += g_maske
    if not anzahl:
        raise SystemExit(f"Keine Gespräche in {args.quelle} gefunden.")

    np.asarray(ids, dtype=typ).tofile(ARBEIT / "chat.bin")
    np.asarray(maske, dtype=np.uint8).tofile(ARBEIT / "chat_maske.bin")
    meta = meta_laden()
    meta["chat_gespraeche"] = anzahl
    meta["chat_tokens"] = len(ids)
    meta_speichern(meta)
    print(f"{anzahl} Gespräche, {len(ids)} Tokens vorbereitet.")
    print("Nächster Schritt: python trainieren.py --modus chat")


if __name__ == "__main__":
    main()
