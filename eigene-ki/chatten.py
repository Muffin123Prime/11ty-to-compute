"""
Mit deiner KI im Terminal reden (komplett offline).
Die App (python app.py) kann dasselbe und mehr. Das hier ist die schlichte Variante.

  python chatten.py                     # Gesprächsmodus (wenn chat.pt existiert)
  python chatten.py --weiterschreiben   # Modell schreibt einfach deinen Text weiter
  python chatten.py --modell basis.pt --temperatur 0.5

Befehle:  /neu (Verlauf löschen)   /ende (beenden)
Mehrzeilige Eingabe: Zeile mit \\ beenden.
"""

import argparse
import sys

from denken import Einstellungen, antworten, weiterschreiben
from gemeinsam import MODELLE, bestes_modell, geraet, modell_laden, tokenizer_laden


def erlauben(name, eingabe):
    return input(f"\n[Die KI will '{name}' benutzen mit: {eingabe!r}. Erlauben? j/n] ").strip().lower() == "j"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--modell", default=None)
    ap.add_argument("--weiterschreiben", action="store_true")
    ap.add_argument("--temperatur", type=float, default=0.7, help="0 = immer gleich, 1 = kreativ")
    ap.add_argument("--top-k", type=int, default=50)
    ap.add_argument("--top-p", type=float, default=0.95)
    ap.add_argument("--laenge", type=int, default=400, help="Max. Tokens pro Antwort")
    ap.add_argument("--system", default=None, help="Optional: deine eigene feste Anweisung")
    args = ap.parse_args()

    dev = geraet()
    pfad = MODELLE / args.modell if args.modell else bestes_modell()
    modell, stand = modell_laden(pfad, dev)
    tok = tokenizer_laden()
    e = Einstellungen(args.temperatur, args.top_k, args.top_p, args.laenge, args.system)
    gespraech = not args.weiterschreiben and stand.get("modus") == "chat"
    print(f"Modell {pfad.name} geladen ({modell.anzahl_parameter() / 1e6:.0f} Mio. Parameter, {dev}).")
    if not gespraech:
        print("Weiterschreib-Modus: Gib einen Anfang ein (z. B. 'def fibonacci(n):'), die KI schreibt weiter.")
    print("/ende zum Beenden.\n")

    verlauf = []
    while True:
        try:
            zeilen = [input("Du: ")]
            while zeilen[-1].endswith("\\"):
                zeilen[-1] = zeilen[-1][:-1]
                zeilen.append(input("... "))
        except (EOFError, KeyboardInterrupt):
            break
        eingabe = "\n".join(zeilen)
        if eingabe.strip() == "/ende":
            break
        if eingabe.strip() == "/neu":
            verlauf = []
            print("(Verlauf gelöscht)\n")
            continue
        print("KI: ", end="")
        if gespraech:
            verlauf.append(("nutzer", eingabe))
            ereignisse = antworten(modell, tok, verlauf, dev, e, erlauben)
        else:
            sys.stdout.write(eingabe)
            ereignisse = weiterschreiben(modell, tok, eingabe, dev, e)
        for ev in ereignisse:
            if ev["art"] == "text":
                sys.stdout.write(ev["text"])
                sys.stdout.flush()
            elif ev["art"] == "werkzeug":
                print(f"\n  [Werkzeug {ev['name']}: {ev['eingabe']!r} -> {ev['ergebnis']!r}]")
            elif ev["art"] == "fertig" and gespraech:
                verlauf += ev["neue_zuege"]
        print("\n")


if __name__ == "__main__":
    main()
