"""
Mit deiner KI reden (komplett offline, im Terminal).

  python chatten.py                 # Gesprächsmodus (wenn chat.pt existiert)
  python chatten.py --weiterschreiben   # Modell schreibt einfach deinen Text weiter
  python chatten.py --modell basis.pt --temperatur 0.5

Befehle im Chat:  /neu (Verlauf löschen)   /ende (beenden)
"""

import argparse
import sys

import torch

from gemeinsam import MODELLE, bestes_modell, chat_prompt, geraet, modell_laden, tokenizer_laden


def antwort_streamen(modell, tok, ids, dev, args):
    x = torch.tensor([ids], dtype=torch.long, device=dev)
    ende = tok.sonder["<|ende|>"]
    neu, ausgegeben = [], ""
    for t in modell.erzeugen(x, max_neu=args.laenge, temperatur=args.temperatur,
                             top_k=args.top_k, top_p=args.top_p, stopp_ids={ende}):
        if t == ende:
            break
        neu.append(t)
        text = tok.dekodieren(neu)
        if not text.endswith("\ufffd"):        # halbe Umlaute abwarten
            sys.stdout.write(text[len(ausgegeben):])
            sys.stdout.flush()
            ausgegeben = text
    print()
    return tok.dekodieren(neu).strip()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--modell", default=None)
    ap.add_argument("--weiterschreiben", action="store_true")
    ap.add_argument("--temperatur", type=float, default=0.7, help="0 = immer gleich, 1 = kreativ")
    ap.add_argument("--top-k", type=int, default=50)
    ap.add_argument("--top-p", type=float, default=0.95)
    ap.add_argument("--laenge", type=int, default=400, help="Max. Tokens pro Antwort")
    ap.add_argument("--system", default=None, help="Feste Anweisung an die KI")
    args = ap.parse_args()

    dev = geraet()
    pfad = MODELLE / args.modell if args.modell else bestes_modell()
    modell, stand = modell_laden(pfad, dev)
    tok = tokenizer_laden()
    gespraech = not args.weiterschreiben and stand.get("modus") == "chat"
    print(f"Modell {pfad.name} geladen ({modell.anzahl_parameter() / 1e6:.0f} Mio. Parameter, {dev}).")
    if not gespraech:
        print("Weiterschreib-Modus: Gib einen Anfang ein (z. B. 'def fibonacci(n):'), die KI schreibt weiter.")
    print("Leere Zeile mit \\ am Ende = mehrzeilige Eingabe. /ende zum Beenden.\n")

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
            ids = chat_prompt(tok, verlauf, args.system)
            platz = max(modell.k.kontext // 2, modell.k.kontext - args.laenge)
            ids = ids[-platz:]   # zu langer Verlauf: nur das Neueste behalten
            verlauf.append(("ki", antwort_streamen(modell, tok, ids, dev, args)))
        else:
            sys.stdout.write(eingabe)
            antwort_streamen(modell, tok, tok.kodieren(eingabe), dev, args)
        print()


if __name__ == "__main__":
    main()
