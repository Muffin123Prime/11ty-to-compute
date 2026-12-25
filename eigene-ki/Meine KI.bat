@echo off
rem Startet deine KI als Desktop-App (ohne schwarzes Fenster).
cd /d "%~dp0"
where pythonw >nul 2>nul && (start "" pythonw desktop.py) || (python desktop.py)
