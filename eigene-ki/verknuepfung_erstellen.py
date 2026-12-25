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


def _bild(groesse):
    """Ein Bild des Symbols (blauer Kreis mit zwei Augen), weich gezeichnet, als BMP-Daten für .ico."""
    pixel = bytearray()
    m, fein = groesse / 2, 4                         # 4x4 Unterpunkte pro Pixel für weiche Kanten
    for y in range(groesse - 1, -1, -1):           # BMP: von unten nach oben
        for x in range(groesse):
            kreis = auge = 0
            for sy in range(fein):
                for sx in range(fein):
                    px, py = x + (sx + 0.5) / fein, y + (sy + 0.5) / fein
                    if (px - m) ** 2 + (py - m) ** 2 <= (m - 0.5) ** 2:
                        kreis += 1
                        if any((px - ax) ** 2 + (py - groesse * 0.44) ** 2 < (groesse * 0.075) ** 2
                               for ax in (groesse * 0.36, groesse * 0.64)):
                            auge += 1
            n = fein * fein
            a = kreis / n
            w = auge / max(kreis, 1)
            farbe = [round(c * (1 - w) + 255 * w) for c in (0xE0, 0x7D, 0x25)]   # BGR von #257de0
            pixel += bytes(farbe + [round(255 * a)])
    maske = bytes(((groesse + 31) // 32) * 4 * groesse)
    kopf = struct.pack("<IiiHHIIiiII", 40, groesse, groesse * 2, 1, 32, 0, len(pixel) + len(maske), 0, 0, 0, 0)
    return kopf + bytes(pixel) + maske


def symbol_malen(pfad, groessen=(16, 32, 48, 256)):
    """Malt das App-Symbol als .ico in mehreren Größen, ohne Zusatzprogramme."""
    bilder = [_bild(g) for g in groessen]
    kopf = struct.pack("<HHH", 0, 1, len(bilder))
    versatz = 6 + 16 * len(bilder)
    eintraege = b""
    for g, b in zip(groessen, bilder):
        eintraege += struct.pack("<BBBBHHII", g % 256, g % 256, 0, 0, 1, 32, len(b), versatz)
        versatz += len(b)
    pfad.write_bytes(kopf + eintraege + b"".join(bilder))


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
