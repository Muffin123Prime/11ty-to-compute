"""
Die KI lernt neues Material dazu.

So geht's:
  1. Neue Dateien (Text, Code, Gespräche im gespraeche-Format) in den Ordner neu/ legen
  2. python dazulernen.py
  3. Fertig: Die Dateien wandern nach gelernt/, das Modell ist aktualisiert.

Damit die KI dabei Altes nicht vergisst, wird neues und altes Material gemischt.
Vorher wird automatisch eine Sicherung des Modells angelegt (modelle/sicherung_*.pt).
"""

import argparse
import shutil
import subprocess
import sys
import time
from pathlib import Path

import numpy as np

from gemeinsam import (ARBEIT, MODELLE, ORDNER, bestes_modell, dateien_finden, datei_lesen,
                       meta_laden, token_typ, tokenizer_laden)
from gespraeche_vorbereiten import gespraeche_lesen

NEU = ORDNER / "neu"
GELERNT = ORDNER / "gelernt"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--schritte", type=int, default=None, help="Standard: passend zur Menge")
    ap.add_argument("--anteil-neu", type=float, default=0.5)
    ap.add_argument("--lr", type=float, default=3e-5)
    args = ap.parse_args()

    tok = tokenizer_laden()
    typ = token_typ(tok.vocab_size)
    marker = {"nutzer": tok.sonder["<|nutzer|>"], "ki": tok.sonder["<|ki|>"], "system": tok.sonder["<|system|>"]}
    ende = tok.sonder["<|ende|>"]

    dateien = list(dateien_finden(NEU))
    if not dateien:
        raise SystemExit("Der Ordner neu/ ist leer. Lege dort neue Dateien ab.")

    ids = []
    for p in dateien:
        text = datei_lesen(p)
        if not text:
            continue
        gespraeche = list(gespraeche_lesen(text)) if "### KI" in text or "### ki" in text else []
        if gespraeche:
            for g in gespraeche:
                for rolle, inhalt in g:
                    ids += [marker[rolle]] + tok.kodieren(inhalt) + [ende]
        else:
            ids += tok.kodieren(text) + [ende]
    print(f"{len(dateien)} neue Dateien, {len(ids):,} Tokens.")

    modell_pfad = bestes_modell()
    import torch
    kontext = torch.load(modell_pfad, map_location="cpu", weights_only=False)["konfig"]["kontext"]
    # Sehr kleine Mengen wiederholen, damit genug für einen Ausschnitt da ist
    while len(ids) < kontext * 4:
        ids = ids + ids
    np.asarray(ids, dtype=typ).tofile(ARBEIT / "neu.bin")

    sicherung = MODELLE / f"sicherung_{time.strftime('%Y%m%d_%H%M%S')}_{modell_pfad.name}"
    shutil.copy2(modell_pfad, sicherung)
    print(f"Sicherung: {sicherung.name}")

    schritte = args.schritte or int(min(3000, max(100, len(ids) / kontext / 2)))
    befehl = [sys.executable, str(ORDNER / "trainieren.py"),
              "--laden", modell_pfad.name, "--speichern", modell_pfad.name,
              "--extra", "neu.bin", "--extra-anteil", str(args.anteil_neu),
              "--schritte", str(schritte), "--lr", str(args.lr)]
    if modell_pfad.name == "chat.pt":
        befehl += ["--modus", "chat"]
        if not (ARBEIT / "chat.bin").exists():
            raise SystemExit("chat.bin fehlt. Zuerst: python gespraeche_vorbereiten.py")
    ergebnis = subprocess.run(befehl, cwd=ORDNER)
    if ergebnis.returncode != 0:
        raise SystemExit("Training fehlgeschlagen. Die Sicherung ist unverändert vorhanden.")

    GELERNT.mkdir(exist_ok=True)
    for p in dateien:
        ziel = GELERNT / p.relative_to(NEU)
        ziel.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(p), ziel)
    print("Fertig dazugelernt. Die Dateien liegen jetzt in gelernt/.")
    print("Tipp: Lege sie später zusätzlich nach daten/, dann sind sie beim nächsten großen Training dabei.")


if __name__ == "__main__":
    main()
