"""
Erzeugt Übungsgespräche für alle Werkzeuge, die eine Funktion uebungen() haben.
Daraus lernt die KI, wann und wie sie ein Werkzeug benutzt.

  python werkzeug_uebungen.py            # schreibt gespraeche/werkzeuge.txt
  python werkzeug_uebungen.py --anzahl 3000
"""

import argparse
import random

import werkzeuge
from gemeinsam import ORDNER

KOEPFE = {"nutzer": "Nutzer", "ki": "KI", "werkzeug": "Werkzeug", "ergebnis": "Ergebnis"}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--anzahl", type=int, default=2000, help="Gespräche pro Werkzeug")
    args = ap.parse_args()
    zufall = random.Random(0)
    gespraeche = []
    for name, w in werkzeuge.alle().items():
        if hasattr(w, "uebungen"):
            neu = list(w.uebungen(args.anzahl, zufall))
            gespraeche += neu
            print(f"  {name}: {len(neu)} Übungsgespräche")
    zufall.shuffle(gespraeche)
    ziel = ORDNER / "gespraeche" / "werkzeuge.txt"
    ziel.write_text("\n===\n".join("\n".join(f"### {KOEPFE[r]}\n{t}" for r, t in g) for g in gespraeche) + "\n",
                    encoding="utf-8")
    print(f"{len(gespraeche)} Gespräche geschrieben nach {ziel}")
    print("Nächster Schritt: Gespräche vorbereiten, dann Gesprächs-Training.")


if __name__ == "__main__":
    main()
