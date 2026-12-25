"""
Die KI trainieren.

Vortraining (lernt Sprache und Code aus deinem Material):
  python trainieren.py --groesse klein
  python trainieren.py --groesse mittel --schritte 50000

Unterbrechen mit Strg+C (oder "Stopp" in der App) speichert den Stand. Weitermachen:
  python trainieren.py --weiter
  python trainieren.py --weiter --schritte 20000      (noch 20000 Schritte dazu)

Gesprächs-Training (lernt zu antworten, nach gespraeche_vorbereiten.py):
  python trainieren.py --modus chat

Bei jedem Speichern wird der Wissensstand gemessen (siehe App, Reiter "Wissen").
"""

import argparse
import json
import math
import time

import numpy as np
import torch

import wissen
from gemeinsam import (ARBEIT, MODELLE, STOPP_DATEI, geraet, json_speichern, meta_laden,
                       rechen_kontext, tokenizer_laden)
from modell import GROESSEN, Konfig, SprachModell

STATUS_PFAD = ARBEIT / "training.json"
VERLAUF_PFAD = ARBEIT / "verlauf.jsonl"


class Daten:
    """Zieht zufällige Textausschnitte aus den vorbereiteten Zahlen-Dateien."""

    def __init__(self, pfad, dtype, kontext, maske_pfad=None):
        if not pfad.exists():
            raise SystemExit(f"{pfad.name} fehlt. Erst die Daten vorbereiten.")
        self.d = np.memmap(pfad, dtype=dtype, mode="r")
        self.m = np.memmap(maske_pfad, dtype=np.uint8, mode="r") if maske_pfad else None
        self.kontext = kontext
        if len(self.d) <= kontext + 1:
            raise SystemExit(f"{pfad.name} ist zu klein für Kontextlänge {kontext}. Mehr Material nötig.")

    def stapel(self, groesse, dev):
        start = np.random.randint(0, len(self.d) - self.kontext - 1, size=groesse)
        x = torch.from_numpy(np.stack([self.d[s:s + self.kontext] for s in start]).astype(np.int64))
        y = torch.from_numpy(np.stack([self.d[s + 1:s + 1 + self.kontext] for s in start]).astype(np.int64))
        m = None
        if self.m is not None:
            m = torch.from_numpy(np.stack([self.m[s + 1:s + 1 + self.kontext] for s in start]).astype(np.float32))
        if dev == "cuda":
            x, y = x.pin_memory().to(dev, non_blocking=True), y.pin_memory().to(dev, non_blocking=True)
        else:
            x, y = x.to(dev), y.to(dev)
        return x, y, (m.to(dev) if m is not None else None)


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
    ap.add_argument("--proben-alle", type=int, default=4, help="Bei jeder N-ten Prüfung Wissensproben beantworten")
    ap.add_argument("--compile", action="store_true", help="torch.compile (schneller auf Linux mit GPU)")
    args = ap.parse_args()

    dev = geraet()
    torch.manual_seed(1337)
    np.random.seed(int(time.time()) % 2**31)
    if dev == "cuda":
        torch.backends.cuda.matmul.allow_tf32 = True
        torch.backends.cudnn.allow_tf32 = True
    rechnen, rechentyp = rechen_kontext(dev)
    STOPP_DATEI.unlink(missing_ok=True)

    meta = meta_laden()
    if not meta:
        raise SystemExit("Keine Daten. Zuerst: python daten_vorbereiten.py")
    dtype = np.dtype(meta["dtype"])
    MODELLE.mkdir(exist_ok=True)
    tok = tokenizer_laden()

    chat = args.modus == "chat"
    ziel = MODELLE / (args.speichern or ("chat.pt" if chat else "basis.pt"))
    quelle = ziel if args.weiter else (MODELLE / args.laden if args.laden else (MODELLE / "basis.pt" if chat else None))
    if not args.weiter and not args.laden and not chat and ziel.exists():
        raise SystemExit(f"{ziel.name} gibt es schon. Weitermachen mit --weiter, "
                         f"oder die Datei löschen/umbenennen, um ganz neu anzufangen.")

    # ---- Modell bauen oder laden -------------------------------------------
    stand = None
    if quelle is not None:
        if not quelle.exists():
            raise SystemExit(f"{quelle} nicht gefunden.")
        stand = torch.load(quelle, map_location=dev, weights_only=False)
        k = Konfig(**stand["konfig"])
        groesse = stand.get("groesse", "?")
        print(f"Lade {quelle.name} (bisher {stand.get('schritt', 0)} Schritte)")
    else:
        k = Konfig(vocab_size=meta["vocab_size"], **GROESSEN[args.groesse])
        groesse = args.groesse
    if k.vocab_size != tok.vocab_size:
        raise SystemExit("Modell und Tokenizer passen nicht zusammen (Tokenizer wurde neu gelernt?). "
                         "Dann muss neu trainiert werden.")
    modell = SprachModell(k).to(dev)
    if stand:
        modell.load_state_dict(stand["modell"])
    print(f"Gerät: {dev} | Modell: {modell.anzahl_parameter() / 1e6:.1f} Mio. Parameter | Kontext {k.kontext}")

    # ---- Einstellungen je nach Modus ---------------------------------------
    if chat:
        train = Daten(ARBEIT / "chat.bin", dtype, k.kontext, ARBEIT / "chat_maske.bin")
        schritte = args.schritte or 1500
        lr_max = args.lr or 5e-5
    else:
        train = Daten(ARBEIT / "train.bin", dtype, k.kontext)
        schritte = args.schritte or 20000
        lr_max = args.lr or (6e-4 if k.breite <= 768 else 3e-4)
    val_pfad = ARBEIT / "val.bin"
    val = (Daten(val_pfad, dtype, k.kontext)
           if val_pfad.exists() and val_pfad.stat().st_size > (k.kontext + 2) * dtype.itemsize else None)
    extra = Daten(ARBEIT / args.extra, dtype, k.kontext) if args.extra else None

    batch = args.batch or (8 if dev == "cpu" else 16)
    akkum = args.akkum or (1 if dev == "cpu" else 4)
    tokens_pro_schritt = batch * akkum * k.kontext

    # ---- Optimierer --------------------------------------------------------
    mit_decay = [p for p in modell.parameters() if p.dim() >= 2]
    ohne_decay = [p for p in modell.parameters() if p.dim() < 2]
    opt = torch.optim.AdamW([{"params": mit_decay, "weight_decay": 0.1},
                             {"params": ohne_decay, "weight_decay": 0.0}],
                            lr=lr_max, betas=(0.9, 0.95), fused=(dev == "cuda"))
    start_schritt = 0
    tokens_gesehen = stand.get("tokens_gesehen", 0) if stand else 0
    if args.weiter and stand and "optimierer" in stand:
        opt.load_state_dict(stand["optimierer"])
        start_schritt = stand.get("schritt", 0)
        schritte = start_schritt + args.schritte if args.schritte else stand.get("geplant", schritte)
        if start_schritt >= schritte:
            raise SystemExit("Training ist schon fertig. Mehr Schritte mit: --weiter --schritte 5000")
    aufwaermen = min(500, (schritte - start_schritt) // 20 + 1) if not args.weiter else min(500, schritte // 20 + 1)
    skalierer = torch.amp.GradScaler("cuda", enabled=(rechentyp == torch.float16))
    rechen_modell = torch.compile(modell) if args.compile else modell
    print(f"{schritte - start_schritt} Schritte | {tokens_pro_schritt:,} Tokens pro Schritt | Lernrate {lr_max}")
    if extra:
        print(f"Dazulernen: {args.extra_anteil:.0%} neues Material, Rest altes (damit nichts vergessen wird)")

    beginn = time.time()

    def status(laeuft, **mehr):
        json_speichern(STATUS_PFAD, dict(
            laeuft=laeuft, modus=args.modus, modell=ziel.name, groesse=groesse, schritt=schritt,
            von=start_schritt, gesamt=schritte, tokens_gesehen=tokens_gesehen, geraet=dev,
            parameter=modell.anzahl_parameter(), beginn=beginn, aktualisiert=time.time(), **mehr))

    def speichern(schritt_jetzt, val_wert):
        tmp = ziel.with_suffix(".tmp")
        torch.save({"modell": modell.state_dict(), "optimierer": opt.state_dict(),
                    "konfig": k.als_dict(), "schritt": schritt_jetzt, "val_verlust": val_wert,
                    "modus": args.modus, "geplant": schritte, "groesse": groesse,
                    "tokens_gesehen": tokens_gesehen}, tmp)
        tmp.replace(ziel)   # erst fertig schreiben, dann ersetzen: nie ein kaputtes Modell

    @torch.no_grad()
    def pruefen():
        if val is None:
            return None
        modell.eval()
        rng_zustand = np.random.get_state()
        np.random.seed(0)   # immer dieselben Prüfstellen
        werte = []
        for _ in range(20):
            x, y, _ = val.stapel(batch, dev)
            with rechnen:
                _, v = rechen_modell(x, y)
            werte.append(v.item())
        np.random.set_state(rng_zustand)
        modell.train()
        return sum(werte) / len(werte)

    # ---- Trainingsschleife -------------------------------------------------
    modell.train()
    letzter_val = stand.get("val_verlust") if (stand and args.weiter) else None
    t0, schritt, pruefungen, tps = time.time(), start_schritt, 0, 0.0
    verlauf = open(VERLAUF_PFAD, "a", encoding="utf-8")
    status(True)
    try:
        for schritt in range(start_schritt, schritte):
            lr = lernrate(schritt, schritte, lr_max, aufwaermen)
            for g in opt.param_groups:
                g["lr"] = lr
            summe = 0.0
            try:
                for _ in range(akkum):
                    d = extra if (extra and np.random.rand() < args.extra_anteil) else train
                    x, y, m = d.stapel(batch, dev)
                    with rechnen:
                        _, verlust = rechen_modell(x, y, m)
                        verlust = verlust / akkum
                    skalierer.scale(verlust).backward()
                    summe += verlust.item()
            except torch.OutOfMemoryError:
                # Grafikkarte voll: kleinere Portionen, dafür öfter. Ergebnis bleibt gleich.
                if batch == 1:
                    raise SystemExit("Das Modell ist zu groß für diese Grafikkarte. Wähle eine kleinere Größe.")
                opt.zero_grad(set_to_none=True)
                x = y = m = verlust = None
                torch.cuda.empty_cache()
                batch, akkum = batch // 2, akkum * 2
                print(f"Grafikkarte voll, nehme kleinere Portionen (batch {batch}, akkum {akkum}).", flush=True)
                continue
            skalierer.unscale_(opt)
            torch.nn.utils.clip_grad_norm_(modell.parameters(), 1.0)
            skalierer.step(opt)
            skalierer.update()
            opt.zero_grad(set_to_none=True)
            tokens_gesehen += tokens_pro_schritt

            if schritt % 20 == 0:
                dauer = time.time() - t0
                t0 = time.time()
                tps = (20 if schritt > start_schritt else 1) * tokens_pro_schritt / max(dauer, 1e-6)
                rest = (schritte - schritt) * tokens_pro_schritt / max(tps, 1)
                print(f"Schritt {schritt:6d}/{schritte} | Fehler {summe:.3f} | lr {lr:.2e} | "
                      f"{tps:,.0f} Tokens/s | noch ca. {rest / 3600:.1f} h", flush=True)
                verlauf.write(json.dumps({"modell": ziel.name, "schritt": schritt, "fehler": round(summe, 4),
                                          "tokens": tokens_gesehen, "zeit": time.time()}) + "\n")
                verlauf.flush()
                status(True, fehler=summe, val=letzter_val, tokens_pro_s=tps, rest_s=rest)

            if (schritt + 1) % args.pruef_alle == 0 or schritt == schritte - 1:
                letzter_val = pruefen()
                if letzter_val is not None:
                    print(f"  >> Prüf-Fehler {letzter_val:.3f} (niedriger = besser)", flush=True)
                    verlauf.write(json.dumps({"modell": ziel.name, "schritt": schritt + 1, "val": round(letzter_val, 4),
                                              "tokens": tokens_gesehen, "zeit": time.time()}) + "\n")
                    verlauf.flush()
                speichern(schritt + 1, letzter_val)
                pruefungen += 1
                status(True, fehler=summe, val=letzter_val, tokens_pro_s=tps, messung=True)
                bereiche = wissen.bereiche_messen(modell, dev)
                proben = (wissen.proben_beantworten(modell, tok, dev, chat)
                          if pruefungen % args.proben_alle == 1 or schritt == schritte - 1 else None)
                wissen.speichern(ziel.name, schritt + 1, tokens_gesehen, bereiche, proben)
                modell.train()

            if STOPP_DATEI.exists():
                print("Stopp angefordert, speichere ...", flush=True)
                speichern(schritt + 1, letzter_val)
                break
    except KeyboardInterrupt:
        print("\nAbgebrochen, speichere ...")
        speichern(schritt, letzter_val)
    finally:
        STOPP_DATEI.unlink(missing_ok=True)
        verlauf.close()
        status(False, fehler=None, val=letzter_val)
    print(f"Gespeichert: {ziel}")


if __name__ == "__main__":
    main()
