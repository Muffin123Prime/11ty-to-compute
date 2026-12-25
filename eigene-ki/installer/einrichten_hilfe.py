"""
Wird vom Installationsprogramm aufgerufen: installiert PyTorch passend zum PC.

- Mit NVIDIA-Grafikkarte: die Grafikkarten-Version (probiert die neueren CUDA-Versionen der Reihe nach)
- Ohne: die normale Version für den Prozessor
- Ist schon eine passende Version da, wird nichts heruntergeladen (z. B. bei einem Update).
"""

import os
import shutil
import subprocess
import sys
import threading
import time

CUDA_VERSIONEN = ["cu132", "cu130", "cu129", "cu128", "cu126"]
OHNE_FENSTER = 0x08000000 if os.name == "nt" else 0   # Windows: keine schwarzen Fenster aufpoppen lassen


def sagen(text):
    print(text, flush=True)


def nvidia_da():
    kandidaten = [shutil.which("nvidia-smi"), os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "nvidia-smi.exe")]
    for k in kandidaten:
        if k and os.path.exists(k):
            try:
                r = subprocess.run([k, "-L"], capture_output=True, text=True, timeout=30, creationflags=OHNE_FENSTER)
                if r.returncode == 0 and "GPU" in r.stdout:
                    sagen("Grafikkarte: " + r.stdout.strip().splitlines()[0])
                    return True
            except (OSError, subprocess.SubprocessError):
                pass
    return False


def torch_pruefen(mit_grafikkarte):
    """Ist schon ein funktionierendes PyTorch da (und nutzt es die Grafikkarte, wenn es eine gibt)?"""
    code = "import torch; print(torch.__version__, torch.cuda.is_available())"
    try:
        r = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=300, creationflags=OHNE_FENSTER)
    except (OSError, subprocess.SubprocessError):
        return False
    if r.returncode != 0:
        return False
    version, cuda = r.stdout.split()[-2:]
    sagen(f"PyTorch {version} ist schon installiert (Grafikkarte: {'ja' if cuda == 'True' else 'nein'}).")
    return cuda == "True" or not mit_grafikkarte


def pip(*args):
    """pip ausführen und dabei regelmäßig ein Lebenszeichen zeigen (der Download dauert lange)."""
    befehl = [sys.executable, "-m", "pip", "install", "--upgrade", "--no-warn-script-location",
              "--disable-pip-version-check", "--progress-bar", "off", *args]
    p = subprocess.Popen(befehl, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                         encoding="utf-8", errors="replace", creationflags=OHNE_FENSTER)
    beginn = time.time()
    fertig = threading.Event()

    def lebenszeichen():
        while not fertig.wait(30):
            sagen(f"   ... lädt noch ({int((time.time() - beginn) / 60)} min). Bitte warten.")

    threading.Thread(target=lebenszeichen, daemon=True).start()
    for zeile in p.stdout:
        zeile = zeile.rstrip()
        if zeile and not zeile.startswith(("  Using cached", "Requirement already satisfied")):
            sagen("   " + zeile[:200])
    p.wait()
    fertig.set()
    return p.returncode == 0


def main():
    test = os.environ.get("MEINEKI_TEST_CUDA")   # nur für den automatischen Windows-Test (ohne Grafikkarte)
    if test:
        return 0 if pip("torch", "--index-url", f"https://download.pytorch.org/whl/{test}") else 1
    sagen("Prüfe den PC ...")
    grafikkarte = nvidia_da()
    if not grafikkarte:
        sagen("Keine NVIDIA-Grafikkarte gefunden. Sie rechnet dann mit dem Prozessor (langsamer).")
    if torch_pruefen(grafikkarte):
        sagen("Nichts herunterzuladen.")
        return 0
    if grafikkarte:
        for v in CUDA_VERSIONEN:
            sagen(f"Lade PyTorch für die Grafikkarte ({v}). Das sind etwa 2-3 GB und kann dauern ...")
            if pip("torch", "--index-url", f"https://download.pytorch.org/whl/{v}") and torch_pruefen(True):
                sagen("Fertig: PyTorch mit Grafikkarte installiert.")
                return 0
            sagen(f"{v} passt nicht, versuche die nächste Version ...")
            subprocess.run([sys.executable, "-m", "pip", "uninstall", "-y", "torch"], capture_output=True,
                           creationflags=OHNE_FENSTER)
        sagen("Keine Grafikkarten-Version hat gepasst. Nehme die Version für den Prozessor.")
    sagen("Lade PyTorch ...")
    if pip("torch") and torch_pruefen(False):
        sagen("Fertig: PyTorch installiert.")
        return 0
    sagen("FEHLER: PyTorch konnte nicht installiert werden. Ist der PC mit dem Internet verbunden?")
    return 1


if __name__ == "__main__":
    sys.exit(main())
