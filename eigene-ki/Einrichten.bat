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

where nvidia-smi >nul 2>nul
if %errorlevel%==0 (
  echo  NVIDIA-Grafikkarte gefunden. Installiere die Grafikkarten-Version.
  echo  Das sind ein paar GB, das dauert eine Weile ...
  python -m pip install --upgrade torch --index-url https://download.pytorch.org/whl/cu124
) else (
  echo  Keine NVIDIA-Grafikkarte gefunden. Installiere die Version fuer den Prozessor.
  python -m pip install --upgrade torch
)
if not %errorlevel%==0 (
  echo.
  echo  Die Installation hat nicht geklappt. Mach ein Foto von diesem Fenster und schick es Claude.
  pause
  exit /b
)

python -m pip install --upgrade numpy
python -m pip install --upgrade pywebview
python verknuepfung_erstellen.py

echo.
echo  ===  Fertig!  ===
python -c "import gemeinsam; print('  Dein PC rechnet mit:', gemeinsam.geraet_name())"
echo.
echo  Auf dem Desktop liegt jetzt "Meine KI". Doppelklick zum Starten.
echo.
pause
