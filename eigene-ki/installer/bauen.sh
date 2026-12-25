#!/usr/bin/env bash
# Baut installer/MeineKI-Setup.exe (läuft unter Linux, braucht makensis: apt install nsis).
#
# Was hineinkommt:
#   - Python 3.12 für Windows (offizielles Paket der Python Software Foundation von nuget.org)
#   - NumPy und pypdf (fertig für Windows, von PyPI)
#   - die App
# PyTorch kommt NICHT hinein (2-3 GB): das lädt der Installer auf dem PC passend zur Grafikkarte.
set -euo pipefail
cd "$(dirname "$0")"
PY_VERSION=3.12.10
VERSION="${VERSION:-$(date +%Y.%m.%d)}"
BAU=bau
CACHE=cache

mkdir -p "$CACHE"
if [ ! -f "$CACHE/python.$PY_VERSION.nupkg" ]; then
  echo "Lade Python $PY_VERSION für Windows ..."
  curl -sSfL -o "$CACHE/python.$PY_VERSION.nupkg" "https://api.nuget.org/v3-flatcontainer/python/$PY_VERSION/python.$PY_VERSION.nupkg"
fi
if ! ls "$CACHE"/numpy-*-cp312-*win_amd64.whl >/dev/null 2>&1 || ! ls "$CACHE"/pypdf-*.whl >/dev/null 2>&1; then
  echo "Lade NumPy und pypdf für Windows ..."
  pip download numpy pypdf --platform win_amd64 --python-version 3.12 --only-binary=:all: -d "$CACHE" -q
fi

rm -rf "$BAU"
mkdir -p "$BAU/python" "$BAU/app"

echo "Entpacke Python ..."
unzip -q "$CACHE/python.$PY_VERSION.nupkg" "tools/*" -d "$BAU/py_tmp"
mv "$BAU/py_tmp/tools/"* "$BAU/python/"
rm -rf "$BAU/py_tmp" "$BAU/python/include" "$BAU/python/libs"

echo "Lege NumPy und pypdf hinein ..."
for whl in "$CACHE"/numpy-*-cp312-*win_amd64.whl "$CACHE"/pypdf-*.whl; do
  unzip -q -o "$whl" -d "$BAU/python/Lib/site-packages"
done

echo "Kopiere die App ..."
QUELLE=..
python3 manifest_bauen.py
cp "$QUELLE"/*.py "$QUELLE"/proben.txt "$QUELLE"/requirements.txt "$QUELLE"/manifest.json "$BAU/app/"
cp -r "$QUELLE"/web "$QUELLE"/werkzeuge "$BAU/app/"
mkdir -p "$BAU/app/installer" "$BAU/app/gespraeche" "$BAU/app/daten" "$BAU/app/neu" "$BAU/app/gelernt"
cp einrichten_hilfe.py "$BAU/app/installer/"
cp "$QUELLE"/gespraeche/_vorlage.muster "$BAU/app/gespraeche/"
for d in daten neu gelernt; do cp "$QUELLE/$d/LIESMICH.txt" "$BAU/app/$d/" 2>/dev/null || true; done
find "$BAU/app" -name "__pycache__" -prune -exec rm -rf {} +
rm -f "$BAU/app/anpassungen.json" "$BAU/app/web/symbol.ico"

echo "Male das Symbol ..."
python3 -c "
import sys; sys.path.insert(0, '$QUELLE')
from pathlib import Path
from verknuepfung_erstellen import symbol_malen
symbol_malen(Path('$BAU/app/web/symbol.ico'))
"

echo "Baue den Installer ..."
makensis -V2 -DVERSION="$VERSION" MeineKI.nsi
ls -lh MeineKI-Setup.exe
