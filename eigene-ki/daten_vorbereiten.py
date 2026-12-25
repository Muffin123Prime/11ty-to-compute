"""
Schritt 1: Lernmaterial vorbereiten.

Liest alle Text- und Code-Dateien aus daten/ und allen angemeldeten Ordnern
(in der App unter "Lernmaterial" oder mit --quelle), lernt daraus den
Tokenizer und wandelt alles in Zahlen um.

Pro Themenbereich (Python, Web, Text Deutsch ...) wird gezählt, wie viel da ist,
und ein kleiner Teil als Prüfmaterial beiseitegelegt. Damit misst die App später,
wie gut die KI jeden Bereich beherrscht. Dieses Prüfmaterial lernt sie nie,
sonst wäre der Test geschummelt.

  python daten_vorbereiten.py
  python daten_vorbereiten.py --quelle D:/code      (Ordner zusätzlich anmelden)
"""

import argparse
import random
import re
import shutil
import time
from collections import defaultdict
from multiprocessing import Pool, cpu_count
from pathlib import Path

import numpy as np

from gemeinsam import (ARBEIT, TOKENIZER_PFAD, bereich_von, dateien_finden, datei_lesen,
                       meta_speichern, quellen_laden, quellen_speichern, token_typ)
from tokenizer import Tokenizer

PRUEF_MAX_TOKENS = 1_000_000   # höchstens so viel Prüfmaterial pro Bereich
PRUEF_JEDE_NTE = 50            # jede 50. Datei eines Bereichs wird Prüfmaterial

_tok = None


def bereich_datei(bereich):
    return re.sub(r"[^a-z0-9]+", "_", bereich.lower()).strip("_") + ".bin"


def _init_worker():
    global _tok
    _tok = Tokenizer.laden(TOKENIZER_PFAD)


def _kodiere_datei(pfad):
    text = datei_lesen(Path(pfad))
    if text is None:
        return None
    ids = _tok.kodieren(text)
    ids.append(_tok.sonder["<|ende|>"])   # Trennzeichen zwischen Dateien
    return bereich_von(pfad, text), len(text.encode("utf-8")), ids


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--quelle", action="append", default=[], help="Ordner dauerhaft als Lernquelle anmelden")
    ap.add_argument("--vocab", type=int, default=16384, help="Größe des Wortschatzes")
    ap.add_argument("--tokenizer-mb", type=float, default=40,
                    help="Wie viele MB Text der Tokenizer zum Lernen bekommt")
    ap.add_argument("--neuer-tokenizer", action="store_true",
                    help="Tokenizer neu lernen (danach muss die KI neu trainiert werden!)")
    args = ap.parse_args()

    quellen = quellen_laden()
    for q in args.quelle:
        q = str(Path(q).resolve())
        if q not in quellen:
            quellen.append(q)
    quellen_speichern(quellen)

    dateien = []
    for q in quellen:
        if Path(q).exists():
            dateien += [str(p) for p in dateien_finden(q)]
        else:
            print(f"Ordner nicht gefunden, übersprungen: {q}")
    if not dateien:
        raise SystemExit("Keine passenden Dateien gefunden. Lege Text/Code in den Ordner daten/.")
    random.Random(0).shuffle(dateien)
    print(f"{len(dateien)} Dateien in {len(quellen)} Ordnern gefunden.")
    ARBEIT.mkdir(exist_ok=True)

    # ---- Tokenizer lernen (einmalig) ---------------------------------------
    if args.neuer_tokenizer or not TOKENIZER_PFAD.exists():
        print("Lerne Tokenizer ...")
        t0 = time.time()
        probe, groesse = [], 0
        for p in dateien:
            text = datei_lesen(Path(p))
            if text:
                probe.append(text)
                groesse += len(text)
                if groesse > args.tokenizer_mb * 1e6:
                    break
        tok = Tokenizer()
        tok.lernen("\n".join(probe), args.vocab)
        tok.speichern(TOKENIZER_PFAD)
        print(f"Tokenizer fertig: {tok.vocab_size} Tokens ({time.time() - t0:.0f} s)")
    else:
        tok = Tokenizer.laden(TOKENIZER_PFAD)
        print(f"Vorhandener Tokenizer wird benutzt ({tok.vocab_size} Tokens).")

    # ---- Alles in Zahlen umwandeln -----------------------------------------
    typ = token_typ(tok.vocab_size)
    pruef_ordner = ARBEIT / "pruefung"
    shutil.rmtree(pruef_ordner, ignore_errors=True)
    pruef_ordner.mkdir()
    stat = defaultdict(lambda: {"dateien": 0, "bytes": 0, "tokens": 0, "pruef_tokens": 0})
    pruef_dateien = {}
    gesamt, t0 = 0, time.time()
    with open(ARBEIT / "train.bin.tmp", "wb") as train, \
            Pool(max(1, cpu_count() - 1), initializer=_init_worker) as pool:
        for i, erg in enumerate(pool.imap(_kodiere_datei, dateien, chunksize=16)):
            if erg:
                bereich, groesse, ids = erg
                s = stat[bereich]
                s["dateien"] += 1
                s["bytes"] += groesse
                arr = np.asarray(ids, dtype=typ)
                if s["dateien"] % PRUEF_JEDE_NTE == 2 and s["pruef_tokens"] < PRUEF_MAX_TOKENS:
                    if bereich not in pruef_dateien:
                        pruef_dateien[bereich] = open(pruef_ordner / bereich_datei(bereich), "wb")
                    arr.tofile(pruef_dateien[bereich])
                    s["pruef_tokens"] += len(ids)
                else:
                    arr.tofile(train)
                    s["tokens"] += len(ids)
                    gesamt += len(ids)
            if (i + 1) % 2000 == 0:
                print(f"  {i + 1}/{len(dateien)} Dateien, {gesamt / 1e6:.1f} Mio. Tokens", flush=True)
    for f in pruef_dateien.values():
        f.close()
    (ARBEIT / "train.bin.tmp").replace(ARBEIT / "train.bin")

    # Gesamt-Prüfmaterial für den Prüf-Fehler während des Trainings
    with open(ARBEIT / "val.bin", "wb") as val:
        for p in sorted(pruef_ordner.glob("*.bin")):
            val.write(p.read_bytes())

    meta_speichern({
        "vocab_size": tok.vocab_size, "dtype": np.dtype(typ).name, "tokens": int(gesamt),
        "dateien": len(dateien), "quellen": quellen, "zeit": time.strftime("%Y-%m-%d %H:%M"),
        "bereiche": {b: dict(v, pruef_datei=bereich_datei(b) if v["pruef_tokens"] else None)
                     for b, v in sorted(stat.items(), key=lambda x: -x[1]["tokens"])},
    })
    print(f"Fertig: {gesamt / 1e6:.1f} Mio. Tokens in {time.time() - t0:.0f} s.")
    for b, v in sorted(stat.items(), key=lambda x: -x[1]["tokens"]):
        print(f"  {b:28s} {v['dateien']:7d} Dateien  {v['tokens'] / 1e6:8.1f} Mio. Tokens")
    print("Nächster Schritt: python trainieren.py --groesse klein")


if __name__ == "__main__":
    main()
