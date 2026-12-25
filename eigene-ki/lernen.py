"""
"Jetzt lernen": alles in einem Schritt, automatisch.

  1. Neues Material einlesen (nur wenn sich etwas geändert hat)
  2. Lesen lernen (Vortraining): beim ersten Mal von null, danach weiter mit dem neuen Material.
     Größe und Dauer werden automatisch passend zu Grafikkarte und Materialmenge gewählt.
  3. Lerngespräche zusammenstellen: aus Code, Werkzeug-Übungen und deinen gemerkten Antworten
  4. Antworten lernen (Gesprächs-Training)

Unterbrechen jederzeit möglich ("Stopp" in der App). Beim nächsten "Jetzt lernen"
geht es dort weiter, wo aufgehört wurde.

  python lernen.py
"""

import subprocess
import sys
import threading
import time

import torch

from gemeinsam import (ARBEIT, MODELLE, ORDNER, dateien_finden, geraet, json_laden, json_speichern,
                       meta_laden, quellen_laden, vram_gb)
from modell import GROESSEN, Konfig

STAND_PFAD = ARBEIT / "lernen.json"
ABBRUCH = ARBEIT / "LERNEN_STOPP"
SPERRE = threading.Lock()
PHASEN = ["Material einlesen", "Lesen lernen", "Gespräche zusammenstellen", "Antworten lernen"]


def melden(nr, text, aktiv=True):
    print(f"\n=== {PHASEN[nr] if nr < len(PHASEN) else 'Fertig'}: {text}", flush=True)
    with SPERRE:
        json_speichern(STAND_PFAD, {"aktiv": aktiv, "phase": nr, "phasen": PHASEN, "text": text,
                                    "zeit": time.time(), "puls": time.time()})


def puls():
    """Lebenszeichen für die App, auch während ein Schritt lange dauert."""
    while True:
        time.sleep(10)
        with SPERRE:
            stand = json_laden(STAND_PFAD)
            if not stand.get("aktiv"):
                return
            stand["puls"] = time.time()
            json_speichern(STAND_PFAD, stand)


def ausfuehren(*befehl):
    if ABBRUCH.exists():
        raise SystemExit("Gestoppt.")
    r = subprocess.run([sys.executable, "-u", *map(str, befehl)], cwd=ORDNER)
    if r.returncode != 0:
        raise SystemExit(f"Fehler in {befehl[0]}")
    if ABBRUCH.exists():
        raise SystemExit("Gestoppt.")


def fingerabdruck():
    """Ändert sich, sobald Lernmaterial dazukommt, wegfällt oder geändert wird."""
    anzahl, groesse, neueste = 0, 0, 0.0
    for q in quellen_laden():
        for p in dateien_finden(q):
            try:
                s = p.stat()
            except OSError:
                continue
            anzahl, groesse, neueste = anzahl + 1, groesse + s.st_size, max(neueste, s.st_mtime)
    return f"{anzahl}-{groesse}-{int(neueste)}", anzahl


def parameter(groesse, vocab):
    k = Konfig(vocab_size=vocab, **GROESSEN[groesse])
    versteckt = 64 * ((int(8 * k.breite / 3) + 63) // 64)
    return vocab * k.breite + k.schichten * (4 * k.breite ** 2 + 3 * k.breite * versteckt)


def groesse_waehlen(tokens, vocab):
    """Größte Größe, die auf die Grafikkarte passt und für die genug Material da ist."""
    gb = vram_gb()
    passt = ["test"]
    if gb >= 4:
        passt.append("klein")
    if gb >= 10:
        passt.append("mittel")
    if gb >= 20:
        passt.append("gross")
    if gb >= 40:
        passt.append("riesig")
    wahl = "test"
    for g in passt:
        if parameter(g, vocab) <= max(tokens, 3e6):   # mindestens 1 Token Material pro Parameter
            wahl = g
    return wahl


def tokens_pro_schritt(kontext):
    return kontext * (8 if geraet() == "cpu" else 64)


def main():
    ARBEIT.mkdir(exist_ok=True)
    ABBRUCH.unlink(missing_ok=True)
    threading.Thread(target=puls, daemon=True).start()
    zustand = json_laden(ARBEIT / "lernzustand.json")
    try:
        # ---- 1. Material ----------------------------------------------------
        abdruck, anzahl = fingerabdruck()
        if anzahl == 0:
            raise SystemExit("Noch kein Lernmaterial. Füge zuerst Dateien hinzu (Büroklammer im Chat).")
        neu_eingelesen = abdruck != zustand.get("fingerabdruck") or not (ARBEIT / "train.bin").exists()
        if neu_eingelesen:
            melden(0, f"{anzahl} Dateien werden gelesen ...")
            ausfuehren("daten_vorbereiten.py")
            zustand["fingerabdruck"] = abdruck
        else:
            melden(0, "Nichts Neues, Material ist schon eingelesen.")
        meta = meta_laden()
        tokens, vocab = meta["tokens"], meta["vocab_size"]

        # ---- 2. Vortraining -------------------------------------------------
        basis = MODELLE / "basis.pt"
        if not basis.exists():
            groesse = groesse_waehlen(tokens, vocab)
            p = parameter(groesse, vocab)
            ziel_tokens = min(20 * p, max(4 * tokens, 2e6))
            schritte = int(max(500, ziel_tokens / tokens_pro_schritt(GROESSEN[groesse]["kontext"])))
            melden(1, f"Erstes Lernen: Größe „{groesse}“ ({p / 1e6:.0f} Mio. Parameter), {schritte} Schritte.")
            ausfuehren("trainieren.py", "--groesse", groesse, "--schritte", schritte)
        else:
            stand = torch.load(basis, map_location="cpu", weights_only=False, mmap=True)
            kontext = stand["konfig"]["kontext"]
            unfertig = stand.get("schritt", 0) < stand.get("geplant", 0)
            dazu = tokens - zustand.get("tokens_gelernt", tokens)
            if neu_eingelesen and dazu != 0:
                schritte = int(max(300, 3 * max(dazu, 0) / tokens_pro_schritt(kontext)))
                menge = f"{dazu / 1e6:.1f} Mio." if dazu >= 1e6 else f"{max(dazu, 0) / 1e3:.0f} Tsd."
                melden(1, f"Neues Material ({menge} Tokens) wird gelernt, {schritte} Schritte.")
                ausfuehren("trainieren.py", "--weiter", "--schritte", schritte)
            elif unfertig:
                melden(1, f"Das Lernen geht weiter bei Schritt {stand['schritt']} von {stand['geplant']}.")
                ausfuehren("trainieren.py", "--weiter")
            else:
                melden(1, "Das Material kennt sie schon.")
        zustand["tokens_gelernt"] = tokens
        json_speichern(ARBEIT / "lernzustand.json", zustand)

        # ---- 3. Gespräche ---------------------------------------------------
        melden(2, "Lerngespräche werden zusammengestellt ...")
        gemerkt = len(list((ORDNER / "gespraeche" / "gemerkt").glob("*.txt")))
        if neu_eingelesen or not (ORDNER / "gespraeche" / "aus_code.txt").exists():
            befehl = ["gespraeche_aus_code.py"]
            for q in quellen_laden():
                befehl += ["--quelle", q]
            subprocess.run([sys.executable, "-u", *befehl], cwd=ORDNER)   # klappt nur, wenn Python-Code dabei ist
        ausfuehren("werkzeug_uebungen.py")
        ausfuehren("gespraeche_vorbereiten.py")

        # ---- 4. Gesprächs-Training ------------------------------------------
        meta = meta_laden()
        kontext = torch.load(basis, map_location="cpu", weights_only=False, mmap=True)["konfig"]["kontext"]
        schritte = int(min(6000, max(500, 2 * meta.get("chat_tokens", 0) / tokens_pro_schritt(kontext))))
        melden(3, f"{meta.get('chat_gespraeche', 0)} Gespräche, {schritte} Schritte.")
        ausfuehren("trainieren.py", "--modus", "chat", "--schritte", schritte)

        zustand["gemerkt_gelernt"] = gemerkt
        json_speichern(ARBEIT / "lernzustand.json", zustand)
        melden(4, "Fertig gelernt!", aktiv=False)
    except SystemExit as e:
        text = str(e) if str(e) else "Abgebrochen."
        with SPERRE:
            stand = json_laden(STAND_PFAD)
            json_speichern(STAND_PFAD, dict(stand, aktiv=False, text=text, fehler=text != "Gestoppt.", zeit=time.time()))
        print(text)
        sys.exit(0 if text == "Gestoppt." else 1)
    finally:
        ABBRUCH.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
