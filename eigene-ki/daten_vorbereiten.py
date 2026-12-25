"""
Schritt 1: Lernmaterial vorbereiten.

Liest alle Text- und Code-Dateien aus einem oder mehreren Ordnern,
lernt daraus den Tokenizer und wandelt alles in Zahlen um.

Beispiele:
  python daten_vorbereiten.py                         # nimmt den Ordner daten/
  python daten_vorbereiten.py --quelle D:/code --quelle daten
  python daten_vorbereiten.py --vocab 32000
"""

import argparse
import random
import time
from multiprocessing import Pool, cpu_count
from pathlib import Path

import numpy as np

from gemeinsam import (ARBEIT, ORDNER, TOKENIZER_PFAD, dateien_finden, datei_lesen,
                       meta_speichern, token_typ)
from tokenizer import Tokenizer

_tok = None


def _init_worker():
    global _tok
    _tok = Tokenizer.laden(TOKENIZER_PFAD)


def _kodiere_datei(pfad):
    text = datei_lesen(Path(pfad))
    if text is None:
        return None
    ids = _tok.kodieren(text)
    ids.append(_tok.sonder["<|ende|>"])   # Trennzeichen zwischen Dateien
    return ids


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--quelle", action="append", help="Ordner mit Lernmaterial (mehrfach möglich)")
    ap.add_argument("--vocab", type=int, default=16384, help="Größe des Wortschatzes")
    ap.add_argument("--tokenizer-mb", type=float, default=40,
                    help="Wie viele MB Text der Tokenizer zum Lernen bekommt")
    ap.add_argument("--neuer-tokenizer", action="store_true",
                    help="Tokenizer neu lernen, auch wenn schon einer existiert")
    args = ap.parse_args()

    quellen = [Path(q) for q in (args.quelle or [ORDNER / "daten"])]
    dateien = []
    for q in quellen:
        if not q.exists():
            raise SystemExit(f"Ordner nicht gefunden: {q}")
        dateien += [str(p) for p in dateien_finden(q)]
    if not dateien:
        raise SystemExit("Keine passenden Dateien gefunden. Lege Text/Code in den Ordner daten/.")
    random.Random(0).shuffle(dateien)
    print(f"{len(dateien)} Dateien gefunden.")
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
    roh = ARBEIT / "alles.bin"
    gesamt, t0 = 0, time.time()
    with open(roh, "wb") as f, Pool(max(1, cpu_count() - 1), initializer=_init_worker) as pool:
        for i, ids in enumerate(pool.imap(_kodiere_datei, dateien, chunksize=16)):
            if ids:
                np.asarray(ids, dtype=typ).tofile(f)
                gesamt += len(ids)
            if (i + 1) % 2000 == 0:
                print(f"  {i + 1}/{len(dateien)} Dateien, {gesamt / 1e6:.1f} Mio. Tokens")

    # ---- 99 % zum Lernen, 1 % zum Prüfen ------------------------------------
    daten = np.memmap(roh, dtype=typ, mode="r")
    grenze = int(len(daten) * 0.99)
    daten[:grenze].tofile(ARBEIT / "train.bin")
    daten[grenze:].tofile(ARBEIT / "val.bin")
    del daten
    roh.unlink()

    meta_speichern({"vocab_size": tok.vocab_size, "dtype": np.dtype(typ).name,
                    "tokens": int(gesamt), "dateien": len(dateien)})
    print(f"Fertig: {gesamt / 1e6:.1f} Mio. Tokens in {time.time() - t0:.0f} s.")
    print("Nächster Schritt: python trainieren.py --groesse klein")


if __name__ == "__main__":
    main()
