"""Hilfsfunktionen, die mehrere Skripte brauchen."""

import json
import os
from contextlib import nullcontext
from pathlib import Path

import numpy as np
import torch

from modell import Konfig, SprachModell
from tokenizer import Tokenizer

ORDNER = Path(__file__).resolve().parent
ARBEIT = ORDNER / "arbeit"     # vorbereitete Daten (Zahlen statt Text)
MODELLE = ORDNER / "modelle"   # gespeicherte KI-Gehirne
TOKENIZER_PFAD = ARBEIT / "tokenizer.json"

# Dateien, die beim Einlesen berücksichtigt werden
ENDUNGEN = {
    ".txt", ".md", ".rst", ".py", ".js", ".ts", ".jsx", ".tsx", ".html", ".css",
    ".json", ".c", ".h", ".cpp", ".hpp", ".cs", ".java", ".kt", ".go", ".rs",
    ".php", ".rb", ".sh", ".sql", ".yaml", ".yml", ".toml", ".lua", ".swift",
    ".njk", ".liquid", ".xml", ".csv", ".tex",
}


def geraet():
    if torch.cuda.is_available():
        return "cuda"
    if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def rechen_kontext(dev):
    """Gemischte Genauigkeit auf der Grafikkarte: schneller, weniger Speicher."""
    if dev == "cuda":
        typ = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
        return torch.autocast("cuda", dtype=typ), typ
    return nullcontext(), torch.float32


def dateien_finden(ordner):
    for wurzel, unterordner, dateien in os.walk(ordner):
        unterordner[:] = [u for u in unterordner if not u.startswith(".")
                          and u not in {"node_modules", "__pycache__", "venv", ".venv"}]
        for name in sorted(dateien):
            p = Path(wurzel) / name
            if name == "LIESMICH.txt":
                continue   # Hinweisdateien in den Ordnern nicht mitlernen
            if p.suffix.lower() in ENDUNGEN:
                yield p


def datei_lesen(pfad, max_bytes=2_000_000):
    try:
        if pfad.stat().st_size > max_bytes:
            return None   # riesige Dateien (z. B. Logs, Datenbanken) überspringen
        text = pfad.read_text(encoding="utf-8")
    except (UnicodeDecodeError, OSError):
        return None
    return text if text.strip() else None


def tokenizer_laden():
    if not TOKENIZER_PFAD.exists():
        raise SystemExit("Kein Tokenizer gefunden. Zuerst: python daten_vorbereiten.py")
    return Tokenizer.laden(TOKENIZER_PFAD)


def token_typ(vocab_size):
    return np.uint16 if vocab_size < 65535 else np.uint32


def meta_speichern(info):
    ARBEIT.mkdir(exist_ok=True)
    (ARBEIT / "meta.json").write_text(json.dumps(info, indent=2), encoding="utf-8")


def meta_laden():
    p = ARBEIT / "meta.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


def modell_laden(pfad, dev):
    stand = torch.load(pfad, map_location=dev, weights_only=False)
    k = Konfig(**stand["konfig"])
    m = SprachModell(k)
    m.load_state_dict(stand["modell"])
    m.to(dev).eval()
    return m, stand


def bestes_modell():
    for name in ("chat.pt", "basis.pt"):
        if (MODELLE / name).exists():
            return MODELLE / name
    raise SystemExit("Noch kein trainiertes Modell. Zuerst: python trainieren.py")


def chat_prompt(tok, verlauf, system=None):
    """Baut aus einem Gesprächsverlauf die Token-Folge, die das Modell sieht."""
    teile = []
    if system:
        teile.append("<|system|>" + system + "<|ende|>")
    for rolle, text in verlauf:
        if rolle == "nutzer":
            teile.append("<|nutzer|>" + text + "<|ende|>")
        else:
            teile.append("<|ki|>" + text + "<|ende|>")
    teile.append("<|ki|>")
    return tok.kodieren("".join(teile), sonder_erlauben=True)
