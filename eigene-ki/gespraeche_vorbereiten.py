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
Optional am Anfang eines Gesprächs: "### System" mit einer Anweisung.

Die KI lernt dabei NUR die Antworten (die Fragen werden beim Lernen ausgeblendet).
"""

import argparse
from pathlib import Path

import numpy as np

from gemeinsam import ARBEIT, ORDNER, meta_laden, token_typ, tokenizer_laden

ROLLEN = {"nutzer": "nutzer", "ki": "ki", "system": "system"}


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
    ende = tok.sonder["<|ende|>"]
    marker = {"nutzer": tok.sonder["<|nutzer|>"], "ki": tok.sonder["<|ki|>"],
              "system": tok.sonder["<|system|>"]}

    ids, maske, anzahl = [], [], 0
    for datei in sorted(Path(args.quelle).rglob("*.txt")):
        for gespraech in gespraeche_lesen(datei.read_text(encoding="utf-8")):
            anzahl += 1
            for rolle, inhalt in gespraech:
                teil = [marker[rolle]] + tok.kodieren(inhalt) + [ende]
                lernen = 1 if rolle == "ki" else 0
                ids += teil
                # Marker nicht lernen, aber Inhalt und <|ende|> der KI-Antwort schon
                maske += [0] + [lernen] * (len(teil) - 1)
    if not anzahl:
        raise SystemExit(f"Keine Gespräche in {args.quelle} gefunden.")

    np.asarray(ids, dtype=typ).tofile(ARBEIT / "chat.bin")
    np.asarray(maske, dtype=np.uint8).tofile(ARBEIT / "chat_maske.bin")
    meta = meta_laden()
    meta["chat_gespraeche"] = anzahl
    meta["chat_tokens"] = len(ids)
    (ARBEIT / "meta.json").write_text(__import__("json").dumps(meta, indent=2), encoding="utf-8")
    print(f"{anzahl} Gespräche, {len(ids)} Tokens vorbereitet.")
    print("Nächster Schritt: python trainieren.py --modus chat")


if __name__ == "__main__":
    main()
