"""
Schreibt eigene-ki/manifest.json: die Liste aller Programmdateien mit Prüfsummen.
Die App vergleicht sie beim Start mit ihren eigenen Dateien und holt sich Neues (aktualisieren.py).
Vor jedem Commit ausführen:  python installer/manifest_bauen.py
"""

import hashlib
import json
import time
from pathlib import Path

ORDNER = Path(__file__).resolve().parent.parent
MUSTER = ["*.py", "*.txt", "*.bat", "*.sh", "web/*.html", "web/*.js", "web/*.css",
          "werkzeuge/*.py", "installer/einrichten_hilfe.py", "gespraeche/_vorlage.muster"]
AUSLASSEN = {"proben.txt"}   # proben.txt darfst du selbst ändern


def main():
    dateien = {}
    for muster in MUSTER:
        for p in sorted(ORDNER.glob(muster)):
            rel = p.relative_to(ORDNER).as_posix()
            if rel in AUSLASSEN or p.name == "LIESMICH.txt":
                continue
            dateien[rel] = hashlib.sha256(p.read_bytes()).hexdigest()
    manifest = {"version": time.strftime("%Y.%m.%d-%H%M"), "dateien": dateien}
    (ORDNER / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"manifest.json: {len(dateien)} Dateien, Version {manifest['version']}")


if __name__ == "__main__":
    main()
