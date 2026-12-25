"""
Wissensstand der KI messen: Was kann sie, was fehlt ihr noch?

Gemessen wird ehrlich am Prüfmaterial, das die KI nie gelernt hat:
Für jeden Themenbereich wird geschaut, wie gut sie das jeweils nächste Stück
vorhersagt (der "Fehler"). Niedriger Fehler = sie versteht den Bereich.

Zusätzlich gibt es "Wissensproben" (Datei proben.txt): feste Aufgaben, die nach
jeder Messung neu beantwortet werden. So siehst du, wie sich ihre Antworten entwickeln.

  python wissen.py              # misst das aktuelle Modell und zeigt das Ergebnis
"""

import time

import numpy as np
import torch

from gemeinsam import (ARBEIT, MODELLE, ORDNER, bestes_modell, chat_prompt, geraet, json_laden,
                       json_speichern, meta_laden, modell_laden, rechen_kontext, tokenizer_laden)

WISSEN_PFAD = ARBEIT / "wissen.json"
PROBEN_PFAD = ORDNER / "proben.txt"

# Fehler (pro Token) -> Stufe. Richtwerte für Code und Text mit diesem Tokenizer.
STUFEN = [
    (5.0, "kennt es kaum"),
    (3.8, "erste Ahnung"),
    (2.9, "kennt den Aufbau"),
    (2.2, "solide"),
    (1.6, "gut"),
    (0.0, "sehr gut"),
]


def stufe(fehler):
    for grenze, name in STUFEN:
        if fehler >= grenze:
            return name
    return STUFEN[-1][1]


def prozent(fehler):
    """Grobe Verständnis-Anzeige von 0 bis 100 (6,0 = 0 %, 1,0 = 100 %)."""
    return max(0, min(100, round((6.0 - fehler) / 5.0 * 100)))


@torch.no_grad()
def bereiche_messen(modell, dev, stapel=6, groesse=8):
    meta = meta_laden()
    dtype = np.dtype(meta.get("dtype", "uint16"))
    rechnen, _ = rechen_kontext(dev)
    k = modell.k.kontext
    rng = np.random.default_rng(0)   # immer dieselben Stellen -> Messungen vergleichbar
    ergebnis = {}
    war_training = modell.training
    modell.eval()
    for bereich, info in meta.get("bereiche", {}).items():
        if not info.get("pruef_datei"):
            continue
        d = np.memmap(ARBEIT / "pruefung" / info["pruef_datei"], dtype=dtype, mode="r")
        laenge = min(k, len(d) - 1)
        if laenge < 32:
            continue
        werte = []
        for _ in range(stapel):
            start = rng.integers(0, len(d) - laenge, size=groesse)
            x = torch.from_numpy(np.stack([d[s:s + laenge] for s in start]).astype(np.int64)).to(dev)
            y = torch.from_numpy(np.stack([d[s + 1:s + 1 + laenge] for s in start]).astype(np.int64)).to(dev)
            with rechnen:
                _, v = modell(x, y)
            werte.append(v.item())
        f = float(np.mean(werte))
        ergebnis[bereich] = {"fehler": round(f, 3), "stufe": stufe(f), "prozent": prozent(f)}
    if war_training:
        modell.train()
    return ergebnis


def proben_lesen():
    if not PROBEN_PFAD.exists():
        return []
    return [p.strip("\n") for p in PROBEN_PFAD.read_text(encoding="utf-8").split("\n===\n") if p.strip()]


@torch.no_grad()
def proben_beantworten(modell, tok, dev, chat, laenge=100):
    from denken import Einstellungen, _schreiben
    e = Einstellungen(temperatur=0, laenge=laenge)
    war_training = modell.training
    modell.eval()
    antworten = []
    for probe in proben_lesen()[:8]:
        if chat:
            ids = chat_prompt(tok, [("nutzer", probe)]) + [tok.sonder["<|ki|>"]]
        else:
            ids = tok.kodieren(probe)
        text = ""
        for _, fertig in _schreiben(modell, tok, ids, dev, e, streamen=False):
            if fertig:
                text = fertig[0]
        antworten.append({"probe": probe, "antwort": text})
    if war_training:
        modell.train()
    return antworten


def speichern(modell_name, schritt, tokens_gesehen, bereiche, proben=None):
    w = json_laden(WISSEN_PFAD, {"messungen": []})
    eintrag = {"zeit": time.strftime("%Y-%m-%d %H:%M"), "modell": modell_name, "schritt": schritt,
               "tokens_gesehen": tokens_gesehen, "bereiche": bereiche}
    if proben is not None:
        eintrag["proben"] = proben
    w["messungen"] = (w.get("messungen", []) + [eintrag])[-300:]
    json_speichern(WISSEN_PFAD, w)


# ------------------------------------------------------------- Was fehlt noch?
def zahl_text(n, stellen=1):
    return f"{n:,.{stellen}f}".replace(",", " ").replace(".", ",").replace(" ", ".")


def tokens_text(n):
    if n >= 1e9:
        return zahl_text(n / 1e9, 1) + " Mrd."
    if n >= 1e6:
        return zahl_text(n / 1e6, 1) + " Mio."
    if n >= 1e3:
        return zahl_text(n / 1e3, 0) + " Tsd."
    return str(int(n))


def empfehlungen(meta, wissen, modelle, laeuft=False):
    """Ehrliche Hinweise, was der KI noch fehlt. Jeder Hinweis: (Wichtigkeit, Text)."""
    tipps = []
    if not meta:
        return [("wichtig", "Noch kein Lernmaterial vorbereitet. Lege Dateien in daten/ oder melde Ordner an, "
                            "dann 'Material vorbereiten'.")]
    tokens = meta.get("tokens", 0)
    bereiche = meta.get("bereiche", {})

    basis = modelle.get("basis.pt")
    if not basis:
        tipps.append(("wichtig", "Sie hat noch nichts gelernt. Starte das Vortraining."))
    else:
        param = basis["parameter"]
        ziel = 20 * param   # Faustregel: 20 Tokens pro Parameter
        gesehen = basis.get("tokens_gesehen", 0)
        if gesehen < ziel:
            tipps.append(("wichtig" if gesehen < ziel / 3 else "hinweis",
                          f"Training erst zu {100 * gesehen / ziel:.0f} % durch. Faustregel für ihre Größe: "
                          f"{tokens_text(ziel)} Tokens sehen, bisher waren es {tokens_text(gesehen)} – Weitertrainieren lohnt sich."))
        if tokens < ziel / 4:
            fehlen_gb = (ziel / 4 - tokens) / 300e6
            tipps.append(("hinweis", f"Für ihre Größe ist wenig Material da ({tokens_text(tokens)} Tokens). "
                                     f"Etwa {zahl_text(max(fehlen_gb, 0.1))} GB mehr würden helfen, sonst lernt sie eher auswendig."))
        if tokens > 60 * param:
            tipps.append(("hinweis", "Sie hat mehr Material, als ihre Größe gut nutzen kann. "
                                     "Eine größere Größe würde mehr daraus machen (wenn die Grafikkarte reicht)."))

    if bereiche.get("Text Deutsch", {}).get("tokens", 0) < 5e6:
        tipps.append(("hinweis", "Kaum deutscher Text. Damit sie gut Deutsch kann: Bücher, Artikel, "
                                 "Wikipedia-Abzug oder eigene Texte hinzufügen."))
    wenig = [b for b, v in bereiche.items() if v["tokens"] < 2e6]
    if wenig:
        tipps.append(("info", "Wenig Material (unter 2 Mio. Tokens) in: " + ", ".join(wenig) +
                      ". Dort lernt sie kaum etwas, bis mehr dazukommt."))

    letzte = (wissen.get("messungen") or [{}])[-1].get("bereiche", {})
    if letzte:
        schwach = sorted(((v["fehler"], b) for b, v in letzte.items()), reverse=True)[:2]
        for f, b in schwach:
            if f > 3.0:
                if b not in wenig:
                    tipps.append(("info", f"Schwach trotz Material: {b} ({stufe(f)}). Mehr Training hilft."))

    if basis and "chat.pt" not in modelle:
        tipps.append(("wichtig", "Gesprächs-Training fehlt. Bis dahin kann sie nur Text weiterschreiben, "
                                 "nicht richtig auf Fragen antworten."))
    if meta.get("chat_gespraeche", 0) and meta["chat_gespraeche"] < 2000:
        tipps.append(("hinweis", f"Nur {zahl_text(meta['chat_gespraeche'], 0)} Lerngespräche. Ab einigen Tausend antwortet sie "
                                 "deutlich zuverlässiger (z. B. 'Gespräche aus Code erzeugen' oder selbst schreiben)."))
    if laeuft:
        tipps.insert(0, ("info", "Training läuft gerade."))
    return tipps


def modelle_uebersicht():
    """Infos zu den gespeicherten Modellen, ohne sie ganz in den Speicher zu laden."""
    info = {}
    for name in ("basis.pt", "chat.pt"):
        p = MODELLE / name
        if not p.exists():
            continue
        stand = torch.load(p, map_location="cpu", weights_only=False, mmap=True)
        param = sum(v.numel() for k, v in stand["modell"].items() if k != "kopf.weight")
        info[name] = {"parameter": param, "schritt": stand.get("schritt", 0),
                      "tokens_gesehen": stand.get("tokens_gesehen", 0), "konfig": stand["konfig"],
                      "groesse": stand.get("groesse"), "geaendert": p.stat().st_mtime,
                      "val_verlust": stand.get("val_verlust")}
    return info


def main():
    dev = geraet()
    pfad = bestes_modell()
    modell, stand = modell_laden(pfad, dev)
    tok = tokenizer_laden()
    b = bereiche_messen(modell, dev)
    p = proben_beantworten(modell, tok, dev, stand.get("modus") == "chat")
    speichern(pfad.name, stand.get("schritt", 0), stand.get("tokens_gesehen", 0), b, p)
    print(f"Modell {pfad.name}, Schritt {stand.get('schritt', 0)}\n")
    for name, v in sorted(b.items(), key=lambda x: x[1]["fehler"]):
        balken = "█" * (v["prozent"] // 5)
        print(f"  {name:28s} {balken:20s} {v['prozent']:3d} %  {v['stufe']}  (Fehler {v['fehler']})")
    print()
    for wichtig, text in empfehlungen(meta_laden(), json_laden(WISSEN_PFAD), modelle_uebersicht()):
        print(f"  [{wichtig}] {text}")


if __name__ == "__main__":
    main()
