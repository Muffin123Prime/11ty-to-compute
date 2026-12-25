"""Beispiel-Werkzeug: rechnet genau (kleine KIs verrechnen sich sonst leicht)."""
import ast
import re
import math
import operator

NAME = "rechnen"
BESCHREIBUNG = "Rechnet einen mathematischen Ausdruck genau aus, z. B. 17*23 oder sqrt(2)."
BEISPIEL = "(17 * 23) + 4"
BESTAETIGEN = False

_OPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv,
        ast.FloorDiv: operator.floordiv, ast.Mod: operator.mod, ast.Pow: operator.pow,
        ast.USub: operator.neg, ast.UAdd: operator.pos}
_FUNKTIONEN = {n: getattr(math, n) for n in ("sqrt", "sin", "cos", "tan", "log", "log10", "exp", "floor", "ceil")}
_FUNKTIONEN.update(abs=abs, round=round)
_KONSTANTEN = {"pi": math.pi, "e": math.e}


def _rechne(k):
    # Nur Zahlen und Rechenzeichen, kein beliebiger Code
    if isinstance(k, ast.Constant) and isinstance(k.value, (int, float)):
        return k.value
    if isinstance(k, ast.BinOp) and type(k.op) in _OPS:
        if isinstance(k.op, ast.Pow) and abs(_rechne(k.right)) > 1000:
            raise ValueError("Exponent zu groß")
        return _OPS[type(k.op)](_rechne(k.left), _rechne(k.right))
    if isinstance(k, ast.UnaryOp) and type(k.op) in _OPS:
        return _OPS[type(k.op)](_rechne(k.operand))
    if isinstance(k, ast.Name) and k.id in _KONSTANTEN:
        return _KONSTANTEN[k.id]
    if isinstance(k, ast.Call) and isinstance(k.func, ast.Name) and k.func.id in _FUNKTIONEN:
        return _FUNKTIONEN[k.func.id](*[_rechne(a) for a in k.args])
    raise ValueError("Nicht erlaubter Ausdruck")


def ausfuehren(eingabe):
    ergebnis = _rechne(ast.parse(re.sub(r"(\d),(\d)", r"\1.\2", eingabe).replace("^", "**").strip(), mode="eval").body)
    if isinstance(ergebnis, float) and ergebnis.is_integer():
        ergebnis = int(ergebnis)
    return str(ergebnis)


def uebungen(anzahl, zufall):
    """Übungsgespräche: zeigt der KI, wie sie dieses Werkzeug benutzt."""
    zeichen = [("+", "plus"), ("-", "minus"), ("*", "mal"), ("/", "geteilt durch")]
    vorlagen = ["Was ist {a} {w} {b}?", "Wie viel ist {a} {w} {b}?", "Rechne {a} {w} {b}.",
                "{a} {w} {b} = ?", "Was ergibt {a} {z} {b}?", "What is {a} {z} {b}?"]
    for _ in range(anzahl):
        a, b = zufall.randint(2, 9999), zufall.randint(2, 999)
        z, w = zufall.choice(zeichen)
        ausdruck = f"{a} {z} {b}"
        ergebnis = ausfuehren(ausdruck)
        if "." in ergebnis:
            ergebnis = str(round(float(ergebnis), 4))
        frage = zufall.choice(vorlagen).format(a=a, b=b, w=w, z=z)
        yield [("nutzer", frage), ("werkzeug", f"{NAME}\n{ausdruck}"), ("ergebnis", ergebnis),
               ("ki", f"{a} {w} {b} ist {ergebnis.replace('.', ',')}.")]
