"""
Schritt 2 (und 4): Die KI trainieren.

Vortraining (lernt Sprache und Code aus deinem Material):
  python trainieren.py --groesse klein
  python trainieren.py --groesse mittel --schritte 50000

Unterbrechen mit Strg+C speichert den Stand. Weitermachen:
  python trainieren.py --weiter

Gesprächs-Training (lernt zu antworten, nach gespraeche_vorbereiten.py):
  python trainieren.py --modus chat
"""

import argparse
import math
import time

import numpy as np
import torch

from gemeinsam import ARBEIT, MODELLE, geraet, meta_laden, rechen_kontext
from modell import GROESSEN, Konfig, SprachModell


class Daten:
    """Zieht zufällige Textausschnitte aus den vorbereiteten Zahlen-Dateien."""

    def __init__(self, pfad, dtype, kontext, maske_pfad=None):
        self.d = np.memmap(pfad, dtype=dtype, mode="r")
        self.m = np.memmap(maske_pfad, dtype=np.uint8, mode="r") if maske_pfad else None
        self.kontext = kontext
        if len(self.d) <= kontext + 1:
            raise SystemExit(f"{pfad.name} ist zu klein für Kontextlänge {kontext}. Mehr Material nötig.")

    def stapel(self, groesse, dev):
        start = np.random.randint(0, len(self.d) - self.kontext - 1, size=groesse)
        x = np.stack([self.d[s:s + self.kontext] for s in start]).astype(np.int64)
        y = np.stack([self.d[s + 1:s + 1 + self.kontext] for s in start]).astype(np.int64)
        x, y = torch.from_numpy(x), torch.from_numpy(y)
        m = None
        if self.m is not None:
            m = torch.from_numpy(np.stack([self.m[s + 1:s + 1 + self.kontext] for s in start]).astype(np.float32))
        if dev == "cuda":
            x, y = x.pin_memory().to(dev, non_blocking=True), y.pin_memory().to(dev, non_blocking=True)
            m = m.to(dev) if m is not None else None
        else:
            x, y = x.to(dev), y.to(dev)
            m = m.to(dev) if m is not None else None
        return x, y, m


def lernrate(schritt, gesamt, maximal, aufwaermen):
    if schritt < aufwaermen:
        return maximal * (schritt + 1) / aufwaermen
    fortschritt = min(1.0, (schritt - aufwaermen) / max(1, gesamt - aufwaermen))
    return maximal * (0.1 + 0.9 * 0.5 * (1 + math.cos(math.pi * fortschritt)))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--modus", choices=["vortraining", "chat"], default="vortraining")
    ap.add_argument("--groesse", choices=list(GROESSEN), default="klein")
    ap.add_argument("--schritte", type=int, default=None, help="Anzahl Lernschritte")
    ap.add_argument("--batch", type=int, default=None, help="Ausschnitte pro Durchgang (weniger = weniger Speicher)")
    ap.add_argument("--akkum", type=int, default=None, help="Durchgänge pro Lernschritt")
    ap.add_argument("--lr", type=float, default=None, help="Lernrate")
    ap.add_argument("--weiter", action="store_true", help="Vom gespeicherten Stand weitermachen")
    ap.add_argument("--laden", default=None, help="Modell, auf dem aufgebaut wird")
    ap.add_argument("--speichern", default=None, help="Wohin das Ergebnis gespeichert wird")
    ap.add_argument("--extra", default=None, help="Zusätzliche .bin-Datei (für dazulernen.py)")
    ap.add_argument("--extra-anteil", type=float, default=0.5)
    ap.add_argument("--pruef-alle", type=int, default=250, help="Alle N Schritte prüfen und speichern")
    ap.add_argument("--compile", action="store_true", help="torch.compile (schneller auf Linux mit GPU)")
    args = ap.parse_args()

    dev = geraet()
    torch.manual_seed(1337)
    np.random.seed(int(time.time()) % 2**31)
    if dev == "cuda":
        torch.backends.cuda.matmul.allow_tf32 = True
        torch.backends.cudnn.allow_tf32 = True
    rechnen, rechentyp = rechen_kontext(dev)

    meta = meta_laden()
    if not meta:
        raise SystemExit("Keine Daten. Zuerst: python daten_vorbereiten.py")
    dtype = np.dtype(meta["dtype"])
    MODELLE.mkdir(exist_ok=True)

    chat = args.modus == "chat"
    ziel = MODELLE / (args.speichern or ("chat.pt" if chat else "basis.pt"))
    quelle = None
    if args.weiter:
        quelle = ziel
    elif args.laden:
        quelle = MODELLE / args.laden
    elif chat:
        quelle = MODELLE / "basis.pt"

    # ---- Modell bauen oder laden -------------------------------------------
    stand = None
    if quelle is not None:
        if not quelle.exists():
            raise SystemExit(f"{quelle} nicht gefunden.")
        stand = torch.load(quelle, map_location=dev, weights_only=False)
        k = Konfig(**stand["konfig"])
        print(f"Lade {quelle.name} (bisher {stand.get('schritt', 0)} Schritte)")
    else:
        k = Konfig(vocab_size=meta["vocab_size"], **GROESSEN[args.groesse])
    modell = SprachModell(k).to(dev)
    if stand:
        modell.load_state_dict(stand["modell"])
    print(f"Gerät: {dev} | Modell: {modell.anzahl_parameter() / 1e6:.1f} Mio. Parameter | Kontext {k.kontext}")

    # ---- Einstellungen je nach Modus ---------------------------------------
    if chat:
        train = Daten(ARBEIT / "chat.bin", dtype, k.kontext, ARBEIT / "chat_maske.bin")
        val = None
        schritte = args.schritte or 1500
        lr_max = args.lr or 5e-5
    else:
        train = Daten(ARBEIT / "train.bin", dtype, k.kontext)
        val = Daten(ARBEIT / "val.bin", dtype, k.kontext) if (ARBEIT / "val.bin").stat().st_size > (k.kontext + 2) * dtype.itemsize else None
        schritte = args.schritte or 20000
        lr_max = args.lr or (6e-4 if k.breite <= 768 else 3e-4)
    if args.extra:
        extra = Daten(ARBEIT / args.extra, dtype, k.kontext)

    batch = args.batch or (8 if dev == "cpu" else 16)
    akkum = args.akkum or (1 if dev == "cpu" else 4)
    aufwaermen = min(500, schritte // 20 + 1)
    print(f"{schritte} Schritte | {batch * akkum * k.kontext:,} Tokens pro Schritt | Lernrate {lr_max}")

    # ---- Optimierer --------------------------------------------------------
    mit_decay = [p for n, p in modell.named_parameters() if p.dim() >= 2]
    ohne_decay = [p for n, p in modell.named_parameters() if p.dim() < 2]
    opt = torch.optim.AdamW([{"params": mit_decay, "weight_decay": 0.1},
                             {"params": ohne_decay, "weight_decay": 0.0}],
                            lr=lr_max, betas=(0.9, 0.95), fused=(dev == "cuda"))
    start_schritt = 0
    if args.weiter and stand and "optimierer" in stand:
        opt.load_state_dict(stand["optimierer"])
        start_schritt = stand.get("schritt", 0)
        schritte = start_schritt + args.schritte if args.schritte else stand.get("geplant", schritte)
        if start_schritt >= schritte:
            raise SystemExit("Training ist schon fertig. Mehr Schritte mit: --weiter --schritte 5000")
    skalierer = torch.amp.GradScaler("cuda", enabled=(rechentyp == torch.float16))
    rechen_modell = torch.compile(modell) if args.compile else modell

    def speichern(schritt, bester_wert):
        torch.save({"modell": modell.state_dict(), "optimierer": opt.state_dict(),
                    "konfig": k.als_dict(), "schritt": schritt, "val_verlust": bester_wert,
                    "modus": args.modus, "geplant": schritte}, ziel)

    @torch.no_grad()
    def pruefen():
        if val is None:
            return None
        modell.eval()
        werte = []
        for _ in range(20):
            x, y, _ = val.stapel(batch, dev)
            with rechnen:
                _, v = rechen_modell(x, y)
            werte.append(v.item())
        modell.train()
        return sum(werte) / len(werte)

    # ---- Trainingsschleife -------------------------------------------------
    modell.train()
    bester = stand.get("val_verlust") if (stand and args.weiter) else None
    if args.extra:
        print(f"Dazulernen: {args.extra_anteil:.0%} neues Material, Rest altes (damit nichts vergessen wird)")
    t0, schritt = time.time(), start_schritt
    try:
        for schritt in range(start_schritt, schritte):
            lr = lernrate(schritt, schritte, lr_max, aufwaermen)
            for g in opt.param_groups:
                g["lr"] = lr
            summe = 0.0
            for _ in range(akkum):
                quelle_daten = extra if (args.extra and np.random.rand() < args.extra_anteil) else train
                x, y, m = quelle_daten.stapel(batch, dev)
                with rechnen:
                    _, verlust = rechen_modell(x, y, m)
                    verlust = verlust / akkum
                skalierer.scale(verlust).backward()
                summe += verlust.item()
            skalierer.unscale_(opt)
            torch.nn.utils.clip_grad_norm_(modell.parameters(), 1.0)
            skalierer.step(opt)
            skalierer.update()
            opt.zero_grad(set_to_none=True)

            if schritt % 20 == 0:
                dauer = time.time() - t0
                t0 = time.time()
                print(f"Schritt {schritt:6d}/{schritte} | Fehler {summe:.3f} | lr {lr:.2e} | {dauer:.1f} s")
            if (schritt + 1) % args.pruef_alle == 0 or schritt == schritte - 1:
                pv = pruefen()
                if pv is not None:
                    print(f"  >> Prüf-Fehler {pv:.3f} (niedriger = besser)")
                speichern(schritt + 1, pv if pv is not None else summe)
    except KeyboardInterrupt:
        print("\nAbgebrochen, speichere ...")
        speichern(schritt, bester)
    print(f"Gespeichert: {ziel}")


if __name__ == "__main__":
    main()
