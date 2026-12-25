"""Hilfsfunktionen, die mehrere Skripte brauchen."""

import json
import os
import re
from contextlib import nullcontext
from pathlib import Path

import numpy as np
import torch

from modell import Konfig, SprachModell
from tokenizer import Tokenizer

ORDNER = Path(__file__).resolve().parent
ARBEIT = ORDNER / "arbeit"     # vorbereitete Daten, Verlauf, Wissensstand
MODELLE = ORDNER / "modelle"   # gespeicherte KI-Gehirne
TOKENIZER_PFAD = ARBEIT / "tokenizer.json"
QUELLEN_PFAD = ARBEIT / "quellen.json"
STOPP_DATEI = ARBEIT / "STOPP"  # existiert sie, beendet sich das Training sauber

# ---------------------------------------------------------------- Themenbereiche
# Jede Datei wird einem Bereich zugeordnet. So siehst du später,
# in welchem Bereich die KI wie viel Material hat und wie gut sie ist.
BEREICHE = {
    "Python": {".py", ".pyi", ".ipynb"},
    "JavaScript/TypeScript": {".js", ".mjs", ".cjs", ".ts", ".jsx", ".tsx", ".vue", ".svelte"},
    "Web (HTML/CSS/Vorlagen)": {".html", ".htm", ".css", ".scss", ".sass", ".less", ".njk", ".liquid", ".hbs", ".ejs"},
    "C/C++": {".c", ".h", ".cpp", ".hpp", ".cc", ".cxx"},
    "C#": {".cs"},
    "Java/Kotlin": {".java", ".kt", ".kts"},
    "Go": {".go"},
    "Rust": {".rs"},
    "PHP": {".php"},
    "Ruby": {".rb"},
    "Swift": {".swift"},
    "Lua": {".lua"},
    "Shell/PowerShell": {".sh", ".bash", ".zsh", ".ps1", ".bat", ".cmd"},
    "SQL": {".sql"},
    "Daten/Konfiguration": {".json", ".yaml", ".yml", ".toml", ".xml", ".csv", ".ini", ".cfg"},
    "Text": {".txt", ".md", ".rst", ".tex", ".org", ".docx", ".odt", ".pdf", ".rtf"},
}
ENDUNGEN = set().union(*BEREICHE.values())
_ENDUNG_ZU_BEREICH = {e: b for b, es in BEREICHE.items() for e in es}

_DE = set("der die das und ist nicht ein eine ich sie es mit auf für von den dem zu im auch sich als wie aber".split())
_EN = set("the and is of to in that it for was on are with as be this have from not by at you".split())


def bereich_von(pfad, text):
    """Ordnet eine Datei einem Bereich zu. Texte werden nach Sprache unterteilt."""
    b = _ENDUNG_ZU_BEREICH.get(Path(pfad).suffix.lower(), "Text")
    if b != "Text":
        return b
    woerter = re.findall(r"[a-zäöüß]+", text[:20000].lower())
    de = sum(w in _DE for w in woerter)
    en = sum(w in _EN for w in woerter)
    if max(de, en) < 5:
        return "Text (sonstige)"
    return "Text Deutsch" if de >= en else "Text Englisch"


def geraet():
    if torch.cuda.is_available():
        return "cuda"
    if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def vram_gb():
    """Speicher der Grafikkarte in GB (0 ohne NVIDIA-Karte)."""
    if torch.cuda.is_available():
        return torch.cuda.get_device_properties(0).total_memory / 1024**3
    return 0.0


def geraet_name():
    if torch.cuda.is_available():
        p = torch.cuda.get_device_properties(0)
        return f"{p.name} ({p.total_memory / 1024**3:.0f} GB)"
    return {"mps": "Apple-Grafik (MPS)"}.get(geraet(), "Prozessor (keine Grafikkarte erkannt)")


def rechen_kontext(dev):
    """Gemischte Genauigkeit auf der Grafikkarte: schneller, weniger Speicher."""
    if dev == "cuda":
        typ = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
        return torch.autocast("cuda", dtype=typ), typ
    return nullcontext(), torch.float32


# ---------------------------------------------------------------- Lernquellen
def quellen_laden():
    """Ordner, aus denen gelernt wird. daten/ ist immer dabei."""
    liste = [str(ORDNER / "daten")]
    if QUELLEN_PFAD.exists():
        for q in json.loads(QUELLEN_PFAD.read_text(encoding="utf-8")):
            if q not in liste:
                liste.append(q)
    return liste


def quellen_speichern(liste):
    ARBEIT.mkdir(exist_ok=True)
    eigene = [q for q in liste if q != str(ORDNER / "daten")]
    QUELLEN_PFAD.write_text(json.dumps(eigene, indent=2, ensure_ascii=False), encoding="utf-8")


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


def _xml_text(xml, absatz_tag):
    import html
    xml = re.sub(rf"</{absatz_tag}>", "\n", xml)
    return html.unescape(re.sub(r"<[^>]+>", "", xml))


def _dokument_lesen(pfad):
    """Word (.docx), LibreOffice (.odt), PDF und RTF als reinen Text lesen."""
    endung = pfad.suffix.lower()
    if endung in (".docx", ".odt"):
        import zipfile
        with zipfile.ZipFile(pfad) as z:
            if endung == ".docx":
                return _xml_text(z.read("word/document.xml").decode("utf-8", "replace"), "w:p")
            return _xml_text(z.read("content.xml").decode("utf-8", "replace"), "text:p")
    if endung == ".pdf":
        try:
            from pypdf import PdfReader
        except ImportError:
            return None
        return "\n".join((seite.extract_text() or "") for seite in PdfReader(pfad).pages)
    if endung == ".rtf":
        roh = pfad.read_bytes().decode("cp1252", "replace")
        roh = re.sub(r"\\'([0-9a-f]{2})", lambda m: bytes([int(m.group(1), 16)]).decode("cp1252", "replace"), roh)
        roh = re.sub(r"\\(par|line)\b ?", "\n", roh)
        return re.sub(r"\\[a-z]+-?\d* ?|[{}]", "", roh)
    return None


def datei_lesen(pfad, max_bytes=5_000_000):
    try:
        if pfad.suffix.lower() in (".docx", ".odt", ".pdf", ".rtf"):
            if pfad.stat().st_size > 50_000_000:
                return None
            text = _dokument_lesen(pfad)
        else:
            if pfad.stat().st_size > max_bytes:
                return None   # riesige Einzeldateien (Logs, Datenbank-Abzüge) überspringen
            roh = pfad.read_bytes()
            try:
                text = roh.decode("utf-8")
            except UnicodeDecodeError:
                text = roh.decode("cp1252", errors="replace")   # ältere Windows-Textdateien
    except Exception:
        return None
    return text if text and text.strip() else None


# ---------------------------------------------------------------- Laden
def tokenizer_laden():
    if not TOKENIZER_PFAD.exists():
        raise SystemExit("Kein Tokenizer gefunden. Zuerst: python daten_vorbereiten.py")
    return Tokenizer.laden(TOKENIZER_PFAD)


def token_typ(vocab_size):
    return np.uint16 if vocab_size < 65535 else np.uint32


def json_laden(pfad, standard=None):
    try:
        return json.loads(Path(pfad).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {} if standard is None else standard


def json_speichern(pfad, daten):
    pfad = Path(pfad)
    pfad.parent.mkdir(exist_ok=True)
    tmp = pfad.with_suffix(".tmp")
    tmp.write_text(json.dumps(daten, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, pfad)   # atomar: nie halb geschriebene Dateien


def meta_speichern(info):
    json_speichern(ARBEIT / "meta.json", info)


def meta_laden():
    return json_laden(ARBEIT / "meta.json")


def modell_laden(pfad, dev):
    stand = torch.load(pfad, map_location=dev, weights_only=False)
    k = Konfig(**stand["konfig"])
    m = SprachModell(k)
    m.load_state_dict(stand["modell"])
    m.to(dev).eval()
    return m, stand


def bestes_modell(pflicht=True):
    for name in ("chat.pt", "basis.pt"):
        if (MODELLE / name).exists():
            return MODELLE / name
    if pflicht:
        raise SystemExit("Noch kein trainiertes Modell. Zuerst: python trainieren.py")
    return None


# ---------------------------------------------------------------- Gesprächsformat
# Rollen im Gespräch und ihr Marker-Token. "werkzeug" = die KI ruft ein Werkzeug auf,
# "ergebnis" = was das Werkzeug zurückgibt.
MARKER = {"nutzer": "<|nutzer|>", "ki": "<|ki|>", "system": "<|system|>",
          "werkzeug": "<|werkzeug|>", "ergebnis": "<|ergebnis|>"}
# Was die KI beim Training lernen soll zu schreiben
KI_ROLLEN = {"ki", "werkzeug"}


def gespraech_kodieren(tok, zuege):
    """Gespräch -> (Tokens, Lernmaske). Gelernt werden nur die Teile der KI."""
    ende = tok.sonder["<|ende|>"]
    ids, maske = [], []
    for rolle, inhalt in zuege:
        teil = [tok.sonder[MARKER[rolle]]] + tok.kodieren(inhalt) + [ende]
        lernen = 1 if rolle in KI_ROLLEN else 0
        ids += teil
        # Bei KI-Teilen lernt sie auch den Marker: so entscheidet sie selbst,
        # ob sie antwortet (<|ki|>) oder erst ein Werkzeug benutzt (<|werkzeug|>).
        maske += [lernen] * len(teil)
    return ids, maske


def chat_prompt(tok, verlauf, system=None):
    """Baut aus einem Gesprächsverlauf die Token-Folge, die das Modell sieht."""
    zuege = ([("system", system)] if system else []) + list(verlauf)
    ids, _ = gespraech_kodieren(tok, zuege)
    return ids
