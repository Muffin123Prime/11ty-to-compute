"""
Erzeugt automatisch Übungsgespräche aus Python-Code, ohne fremde KI.

Jede Funktion, die eine Beschreibung (Docstring) hat, ergibt zwei Gespräche:
  1. "Schreibe eine Funktion, die ..."   -> KI antwortet mit dem Code
  2. "Was macht dieser Code?"            -> KI antwortet mit der Beschreibung

So lernt die KI, auf Anfragen zu programmieren und Code zu erklären.
Die Antworten stammen 1:1 aus echtem, von Menschen geschriebenem Code.

  python gespraeche_aus_code.py --quelle daten
  python gespraeche_aus_code.py --quelle D:/meine_projekte --max 20000
"""

import argparse
import ast
import random
import textwrap
from pathlib import Path

from gemeinsam import ORDNER, datei_lesen

ANFRAGEN = [
    "Schreibe eine Python-Funktion `{sig}`. {doc}",
    "Programmiere `{sig}` in Python: {doc}",
    "Ich brauche eine Funktion `{sig}`. Sie soll Folgendes tun: {doc}",
    "Write a Python function `{sig}`. {doc}",
]
ERKLAEREN = [
    "Was macht dieser Code?\n\n{code}",
    "Erkläre mir diese Funktion:\n\n{code}",
    "What does this function do?\n\n{code}",
]


def ohne_docstring(knoten, quelltext):
    """Funktionsquelltext ohne den Docstring (sonst stünde die Antwort in der Frage)."""
    zeilen = quelltext.splitlines()
    doc = knoten.body[0]
    code = zeilen[knoten.lineno - 1:doc.lineno - 1] + zeilen[doc.end_lineno:knoten.end_lineno]
    return textwrap.dedent("\n".join(code)).strip()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--quelle", action="append", help="Ordner mit .py-Dateien")
    ap.add_argument("--ziel", default=str(ORDNER / "gespraeche" / "aus_code.txt"))
    ap.add_argument("--max", type=int, default=50000, help="Höchstens so viele Gespräche")
    ap.add_argument("--max-zeilen", type=int, default=60, help="Längere Funktionen überspringen")
    args = ap.parse_args()

    zufall = random.Random(0)
    gespraeche = []
    for q in args.quelle or [str(ORDNER / "daten")]:
        for pfad in Path(q).rglob("*.py"):
            text = datei_lesen(pfad)
            if not text:
                continue
            try:
                baum = ast.parse(text)
            except (SyntaxError, ValueError):
                continue
            for k in ast.walk(baum):
                if not isinstance(k, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    continue
                doc = ast.get_docstring(k)
                if not doc or len(doc) < 20 or k.name.startswith("_"):
                    continue
                if k.end_lineno - k.lineno > args.max_zeilen or isinstance(k.body[0], ast.Pass):
                    continue
                if len(k.body) < 2:
                    continue   # nur Docstring, kein echter Code
                ganz = textwrap.dedent("\n".join(text.splitlines()[k.lineno - 1:k.end_lineno])).strip()
                if k.decorator_list:
                    continue
                kurz_doc = doc.split("\n\n")[0].replace("\n", " ").strip()
                sig = f"{k.name}({ast.unparse(k.args)})"
                gespraeche.append((zufall.choice(ANFRAGEN).format(sig=sig, doc=kurz_doc),
                                   "```python\n" + ganz + "\n```"))
                gespraeche.append((zufall.choice(ERKLAEREN).format(code="```python\n" + ohne_docstring(k, text) + "\n```"),
                                   f"Die Funktion `{k.name}`: {doc.strip()}"))

    zufall.shuffle(gespraeche)
    gespraeche = gespraeche[:args.max]
    if not gespraeche:
        raise SystemExit("Keine Funktionen mit Beschreibung gefunden.")
    with open(args.ziel, "w", encoding="utf-8") as f:
        for i, (frage, antwort) in enumerate(gespraeche):
            if i:
                f.write("\n===\n")
            f.write(f"### Nutzer\n{frage}\n### KI\n{antwort}\n")
    print(f"{len(gespraeche)} Gespräche geschrieben nach {args.ziel}")
    print("Nächster Schritt: python gespraeche_vorbereiten.py")


if __name__ == "__main__":
    main()
