@echo off
rem Richtet deine KI ein: findet die Grafikkarte, installiert alles Noetige,
rem legt die Verknuepfung "Meine KI" auf den Desktop. Einfach doppelklicken.
cd /d "%~dp0"
title Meine KI wird eingerichtet
echo.
echo  ===  Meine KI wird eingerichtet  ===
echo.

python -c "import sys" >nul 2>nul
if not %errorlevel%==0 (
  echo  Python fehlt noch.
  echo  Gleich oeffnet sich die Python-Seite. Dort "Download Python" klicken und installieren.
  echo  WICHTIG: Unten im Installer "Add python.exe to PATH" anhaken!
  echo  Danach diese Datei noch einmal doppelklicken.
  start https://www.python.org/downloads/
  echo.
  pause
  exit /b
)

python -c "import sys; print('  Python', sys.version.split()[0])"

where nvidia-smi >nul 2>nul
if not %errorlevel%==0 goto ohne_grafikkarte

echo  NVIDIA-Grafikkarte gefunden. Suche die passende Grafikkarten-Version ...
echo  Das sind ein paar GB, das dauert eine Weile.
for %%v in (cu132 cu130 cu129 cu128 cu126 cu124) do (
  echo  Versuche %%v ...
  python -m pip install --upgrade torch --index-url https://download.pytorch.org/whl/%%v 2>nul && goto torch_ok
)
echo  Keine Grafikkarten-Version passt zu diesem Python. Nehme die normale Version.

:ohne_grafikkarte
echo  Installiere PyTorch ...
python -m pip install --upgrade torch
if not %errorlevel%==0 (
  echo.
  echo  Die Installation hat nicht geklappt. Mach ein Foto von diesem Fenster und schick es Claude.
  pause
  exit /b
)

:torch_ok
python -m pip install --upgrade numpy
python -m pip install --upgrade pywebview
python verknuepfung_erstellen.py

echo.
echo  ===  Fertig!  ===
python -c "import torch, gemeinsam; print('  Dein PC rechnet mit:', gemeinsam.geraet_name()); print('  PyTorch', torch.__version__)"
echo.
echo  Auf dem Desktop liegt jetzt "Meine KI". Doppelklick zum Starten.
echo.
pause
