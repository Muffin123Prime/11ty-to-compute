"""
Legt eine Verknüpfung "Meine KI" auf den Desktop (Windows und Linux).
Doppelklick darauf startet die Desktop-App.

  python verknuepfung_erstellen.py
"""

import os
import struct
import subprocess
import sys
from pathlib import Path

ORDNER = Path(__file__).resolve().parent
SYMBOL = ORDNER / "web" / "symbol.ico"


def symbol_malen(pfad, groesse=64):
    """Malt das App-Symbol (blauer Kreis mit zwei Augen) als .ico, ohne Zusatzprogramme."""
    pixel = bytearray()
    m = (groesse - 1) / 2
    for y in range(groesse - 1, -1, -1):           # BMP: von unten nach oben
        for x in range(groesse):
            r = ((x - m) ** 2 + (y - m) ** 2) ** 0.5
            auge = any(((x - ax) ** 2 + (y - groesse * 0.44) ** 2) ** 0.5 < groesse * 0.075
                       for ax in (groesse * 0.34, groesse * 0.66))
            if r > m:
                pixel += bytes([0, 0, 0, 0])
            elif auge:
                pixel += bytes([255, 255, 255, 255])
            else:
                pixel += bytes([0xE0, 0x7D, 0x25, 255])   # BGRA von #257de0
    maske = bytes(((groesse + 31) // 32) * 4 * groesse)
    kopf = struct.pack("<IiiHHIIiiII", 40, groesse, groesse * 2, 1, 32, 0, len(pixel) + len(maske), 0, 0, 0, 0)
    bild = kopf + bytes(pixel) + maske
    ico = struct.pack("<HHH", 0, 1, 1) + struct.pack("<BBBBHHII", groesse, groesse, 0, 0, 1, 32, len(bild), 22) + bild
    pfad.write_bytes(ico)


def windows():
    desktop = subprocess.run(["powershell", "-NoProfile", "-Command", "[Environment]::GetFolderPath('Desktop')"],
                             capture_output=True, text=True).stdout.strip()
    pythonw = Path(sys.executable).with_name("pythonw.exe")
    programm = pythonw if pythonw.exists() else Path(sys.executable)
    ziel = Path(desktop) / "Meine KI.lnk"
    befehl = (
        "$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:ZIEL);"
        "$s.TargetPath = $env:PROGRAMM; $s.Arguments = '\"' + $env:SKRIPT + '\"';"
        "$s.WorkingDirectory = $env:ORDNER; $s.IconLocation = $env:SYMBOL; $s.Description = 'Meine eigene KI'; $s.Save()")
    umgebung = dict(os.environ, ZIEL=str(ziel), PROGRAMM=str(programm), SKRIPT=str(ORDNER / "desktop.py"),
                    ORDNER=str(ORDNER), SYMBOL=str(SYMBOL))
    subprocess.run(["powershell", "-NoProfile", "-Command", befehl], env=umgebung, check=True)
    return ziel


def linux():
    eintrag = (f"[Desktop Entry]\nType=Application\nName=Meine KI\nComment=Meine eigene KI\n"
               f"Exec=\"{sys.executable}\" \"{ORDNER / 'desktop.py'}\"\nPath={ORDNER}\nIcon={SYMBOL}\nTerminal=false\n")
    ziele = [Path.home() / ".local/share/applications/meine-ki.desktop"]
    if (Path.home() / "Desktop").exists():
        ziele.append(Path.home() / "Desktop" / "meine-ki.desktop")
    for z in ziele:
        z.parent.mkdir(parents=True, exist_ok=True)
        z.write_text(eintrag, encoding="utf-8")
        z.chmod(0o755)
    return ziele[-1]


def main():
    symbol_malen(SYMBOL)
    if os.name == "nt":
        print(f"Verknüpfung angelegt: {windows()}")
    elif sys.platform == "darwin":
        print("Auf dem Mac: start.sh doppelklicken oder ins Dock ziehen.")
    else:
        print(f"Verknüpfung angelegt: {linux()}")


if __name__ == "__main__":
    main()
