"""
Automatische Updates der App (nur Programmcode, nie deine Daten).

Beim Start schaut die App in einer kleinen Liste (manifest.json im GitHub-Repository) nach,
ob es neuere Programmdateien gibt. Geänderte Dateien werden heruntergeladen, mit ihrer
Prüfsumme kontrolliert und ersetzt. Gelerntes, Modelle, Lernmaterial und Chats werden
nie angefasst und nie hochgeladen.

Ohne Internet startet die App ganz normal. Abschalten: Einstellungen, "Updates".

  python aktualisieren.py          # von Hand prüfen und installieren
"""

import hashlib
import json
import os
import sys
import urllib.request
from pathlib import Path, PurePosixPath

ORDNER = Path(__file__).resolve().parent
QUELLE = "https://raw.githubusercontent.com/Muffin123Prime/11ty-to-compute/claude/kind-keller-6oi0z3/eigene-ki/"
EINSTELLUNGEN = ORDNER / "arbeit" / "einstellungen.json"
ERLAUBTE_ENDUNGEN = {".py", ".js", ".css", ".html", ".txt", ".muster", ".md", ".bat", ".sh"}
NIE_ANFASSEN = {"arbeit", "modelle", "daten", "neu", "gelernt"}


def einstellungen():
    try:
        return json.loads(EINSTELLUNGEN.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def einstellung_setzen(**werte):
    e = dict(einstellungen(), **werte)
    EINSTELLUNGEN.parent.mkdir(exist_ok=True)
    EINSTELLUNGEN.write_text(json.dumps(e, ensure_ascii=False, indent=2), encoding="utf-8")


def an():
    return einstellungen().get("updates", True)


def pruefsumme(pfad):
    return hashlib.sha256(pfad.read_bytes()).hexdigest()


def lokale_version():
    try:
        return json.loads((ORDNER / "manifest.json").read_text(encoding="utf-8")).get("version", "?")
    except (OSError, ValueError):
        return "?"


def _laden(pfad, timeout):
    with urllib.request.urlopen(QUELLE + urllib.request.quote(pfad), timeout=timeout) as r:
        return r.read()


def _sicher(pfad):
    p = PurePosixPath(pfad)
    return (not p.is_absolute() and ".." not in p.parts and p.parts and p.parts[0] not in NIE_ANFASSEN
            and (p.suffix in ERLAUBTE_ENDUNGEN or p.name == "manifest.json"))


def pruefen(timeout=5):
    """Liefert (neue_version, [geänderte Dateien]) oder (None, []) ohne Internet."""
    try:
        manifest = json.loads(_laden("manifest.json", timeout))
    except Exception:
        return None, []
    geaendert = []
    for pfad, summe in manifest.get("dateien", {}).items():
        if not _sicher(pfad):
            continue
        lokal = ORDNER / pfad
        if not lokal.exists() or pruefsumme(lokal) != summe:
            geaendert.append(pfad)
    return manifest, geaendert


def installieren(timeout=5, melden=print):
    """Prüft und installiert. Liefert die Liste der ersetzten Dateien."""
    manifest, geaendert = pruefen(timeout)
    if not manifest or not geaendert:
        return []
    neu = {}
    for pfad in geaendert:   # erst alles herunterladen und prüfen, dann ersetzen
        daten = _laden(pfad, max(timeout, 30))
        if hashlib.sha256(daten).hexdigest() != manifest["dateien"][pfad]:
            raise ValueError(f"Prüfsumme stimmt nicht: {pfad}")
        neu[pfad] = daten
    for pfad, daten in neu.items():
        ziel = ORDNER / pfad
        ziel.parent.mkdir(parents=True, exist_ok=True)
        tmp = ziel.with_name(ziel.name + ".neu")
        tmp.write_bytes(daten)
        os.replace(tmp, ziel)
    (ORDNER / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    melden(f"Update installiert: {len(neu)} Datei(en), Version {manifest.get('version')}")
    return list(neu)


if __name__ == "__main__":
    erg = installieren(timeout=15)
    print("Alles aktuell." if not erg else "\n".join(erg))
    sys.exit(0)
