# Meine KI – komplett selbst gebaut, komplett offline

Eine Sprach-KI nach dem Transformer-Prinzip (dieselbe Bauart wie große Chat-KIs),
**von Grund auf selbst geschrieben**. Sie baut auf **keiner anderen KI** auf und
lädt keine fremden Modelle. Am Anfang weiß sie nichts. Alles, was sie kann, lernt
sie aus dem Material, das **du** ihr gibst. Sie hat auch keine eingebauten Regeln
und keine vorgegebene Persönlichkeit. Sie wird so, wie das Material ist, aus dem sie lernt.

- **Desktop-App** (eigenes Fenster) und **im Browser** nutzbar
- **Keine Anmeldung.** Sie ist nur für dich und läuft nur auf deinem PC.
- **Wissen sehen:** pro Themenbereich, wie gut sie ihn kann und was ihr noch fehlt
- **Lernmaterial in Gigabytes:** Ordner anmelden oder Dateien hochladen
- **Dazulernen:** auch aus deinen Korrekturen im Chat
- **Werkzeuge:** Grundlage für später (PC steuern, Browser, …), wie bei Claude oder ChatGPT

Von außen kommen nur **PyTorch** und **NumPy** (Rechen-Bibliotheken, keine KI) und
optional **pywebview** (für das App-Fenster).

---

## Ehrlich: Was sie können wird

Wie gut die KI wird, hängt an drei Dingen: **Grafikkarte, Menge des Lernmaterials, Trainingszeit.**

| Größe    | Parameter  | Grafikkarte (VRAM) | Richtwert Training | Was du erwarten kannst |
|----------|-----------:|--------------------|--------------------|------------------------|
| `test`   | ~2 Mio.    | keine (CPU)        | Minuten            | Nur zum Ausprobieren |
| `klein`  | ~30 Mio.   | ab 6–8 GB          | 1–2 Tage           | Richtige Python-Syntax, einfache Funktionen |
| `mittel` | ~95 Mio.   | ab 12 GB           | 3–7 Tage           | Brauchbare kurze Funktionen, versteht einfache Anfragen |
| `gross`  | ~320 Mio.  | ab 24 GB           | 2–4 Wochen         | Deutlich besser, löst und erklärt einfache Aufgaben |
| `riesig` | ~700 Mio.  | 48 GB / 2 Karten   | 1–2 Monate         | Das Beste, was zu Hause machbar ist |

Die Zeiten sind grobe Richtwerte für ein Training mit genug Material.

Das Niveau von ChatGPT oder Claude erreicht sie nicht. Solche Modelle sind etwa tausendmal
größer und laufen auf Tausenden Grafikkarten. Deine KI wird ein kleiner, aber **echter und
eigener** Helfer.

Faustregel: Sie sollte etwa **20 Tokens pro Parameter** sehen. 1 GB Code ergibt etwa
300 Mio. Tokens. Die App zeigt dir genau an, wie weit sie ist und was fehlt.

---

## 1. Einrichten (einmalig)

**Windows, der einfache Weg:** Doppelklick auf **`Einrichten.bat`**. Das Programm

- prüft, ob Python da ist, und öffnet sonst die Download-Seite
  (bei der Installation **"Add python.exe to PATH"** anhaken, danach `Einrichten.bat` noch einmal starten),
- erkennt, ob dein PC eine NVIDIA-Grafikkarte hat, und installiert die passende PyTorch-Version,
- installiert NumPy und pywebview,
- legt die Verknüpfung **"Meine KI"** auf den Desktop
- und zeigt am Ende, womit dein PC rechnet (Grafikkarte oder Prozessor).

**Von Hand (oder Linux/Mac):**
```
pip install torch --index-url https://download.pytorch.org/whl/cu124   (NVIDIA)
pip install torch                                                     (ohne NVIDIA)
pip install numpy pywebview
python verknuepfung_erstellen.py
```

Ab hier brauchst du **kein Internet mehr**.

## 2. Starten

| So | Wie |
|---|---|
| Desktop-App | Doppelklick auf **Meine KI** (Desktop) oder `Meine KI.bat` (Linux/Mac: `start.sh`) |
| Im Browser | `Meine KI im Browser.bat` oder `python app.py`, dann http://127.0.0.1:7860 |

Beides ist dieselbe App. Du kannst auch beides gleichzeitig offen haben.

---

## 3. Die App

**Chat:** Hier redest du mit ihr. Unter jeder Antwort gibt es zwei Knöpfe:
- **Gut so, merken:** Die Antwort wird als Lernmaterial gespeichert.
- **Korrigieren & merken:** Du schreibst, wie die Antwort hätte lauten sollen.

Beides lernt sie beim nächsten "Dazulernen". Gespräche werden nur in deinem Browser bzw. Fenster gespeichert.

**Wissen:** Hier siehst du, was sie weiß und was ihr fehlt.
- Pro Bereich (Python, Web, Text Deutsch, …): wie gut sie ihn kann. Gemessen an
  Prüfmaterial, das sie nie gelernt hat, also ehrlich und ohne Schummeln.
- **Was ihr noch fehlt:** konkrete Hinweise, zum Beispiel "Kaum deutscher Text",
  "Training erst zu 30 % durch" oder "Gesprächs-Training fehlt".
- **Entwicklung** über das Training hinweg.
- **Wissensproben:** feste Aufgaben aus `proben.txt`, jeweils "früher" und "jetzt"
  nebeneinander. Die Aufgaben kannst du selbst ändern.

**Lernmaterial:**
- **Ordner anmelden** (am besten für Gigabytes, es wird nichts kopiert) oder Dateien/Ordner
  **hochladen** (landen in `daten/hochgeladen`).
- **Material vorbereiten:** Danach siehst du, wie viel pro Bereich da ist.
- **Lerngespräche:** aus Code erzeugen oder selbst schreiben (`gespraeche/`, Format in `_vorlage.muster`).
- **Dazulernen:** alles aus `neu/` nachtrainieren.

**Training:** Vortraining starten oder fortsetzen, Gesprächs-Training, Stopp,
Fortschritt, Restzeit, Lernkurve und Protokoll.

**Werkzeuge:** welche Fähigkeiten sie benutzen kann (siehe unten).

### Typischer Ablauf

1. Lernmaterial: Ordner anmelden, dann **Material vorbereiten**
2. Training: **Vortraining starten** (Größe passend zur Grafikkarte)
3. Lernmaterial: **Gespräche aus Code erzeugen**, dazu eigene Gespräche schreiben.
   Werkzeuge: **Werkzeug-Übungen erzeugen**. Danach **Gespräche vorbereiten**.
4. Training: **Gesprächs-Training starten**
5. Chatten, Antworten merken oder korrigieren, ab und zu **Dazulernen**
6. Mehr Material dazu: wieder vorbereiten und **Weitertrainieren**

Während das Training läuft, kannst du weiter chatten. Die App nimmt automatisch immer
den neuesten gespeicherten Stand.

---

## Wichtig zur Sicherheit (keine Anmeldung)

Die App läuft nur auf `127.0.0.1`, also nur auf deinem PC. Andere Geräte kommen nicht
heran, und Webseiten, die du im Browser offen hast, werden abgewiesen. Eine Seite im
Internet kann deine KI also nicht heimlich benutzen.

`python app.py --netzwerk` macht sie im **Heimnetz** erreichbar, zum Beispiel vom Handy.
Dann kann aber **jedes Gerät in deinem WLAN** sie ohne Anmeldung benutzen. Das sollte
man nur im eigenen Netz tun, und **nicht mehr**, sobald sie Werkzeuge hat, die den PC steuern.

---

## Werkzeuge (Grundlage für PC- und Browser-Steuerung)

Jede Datei in `werkzeuge/` ist eine Fähigkeit. Mitgeliefert sind zwei harmlose Beispiele:
`rechnen` (rechnet genau) und `uhrzeit`.

Die KI entscheidet bei jeder Antwort selbst, ob sie direkt antwortet oder erst ein
Werkzeug benutzt. Das lernt sie aus Gesprächen mit `### Werkzeug` / `### Ergebnis`
(siehe Vorlage). Jedes Werkzeug kann mit `uebungen()` seine eigenen Übungsgespräche erzeugen.

Neue Werkzeuge sind einfach neue Dateien, ohne Änderung am Modell. Für die Zukunft sind
im Tokenizer schon Plätze reserviert. Für PC-Steuerung oder Browser musst du die KI
deshalb nicht neu trainieren, sondern nur Übungsgespräche dazulernen lassen.
Werkzeuge, die etwas am PC verändern, bekommen `BESTAETIGEN = True`: Dann fragt die
App vor jedem Aufruf nach.

---

## Für Fortgeschrittene: alles auch im Terminal

```
python daten_vorbereiten.py [--quelle D:/code]
python trainieren.py --groesse mittel        (--weiter, --schritte, --batch, --akkum, --compile)
python gespraeche_aus_code.py --quelle daten
python werkzeug_uebungen.py
python gespraeche_vorbereiten.py
python trainieren.py --modus chat
python wissen.py                              (Wissensstand im Terminal)
python dazulernen.py
python chatten.py
```

Bei "out of memory": kleinere `--batch` (z. B. 8) und dafür größere `--akkum` (z. B. 8).

| Datei | Aufgabe |
|---|---|
| `app.py`, `web/` | Die App (Server nur auf deinem PC und Oberfläche) |
| `desktop.py` | Startet die App als eigenes Fenster |
| `tokenizer.py` | Text ⇄ Zahlen, lernt seinen Wortschatz selbst |
| `modell.py` | Der Transformer (Attention, RoPE, RMSNorm, SwiGLU) |
| `denken.py` | Antwort-Ablauf: antworten oder Werkzeug benutzen |
| `trainieren.py` | Vortraining und Gesprächs-Training |
| `wissen.py` | Misst den Wissensstand, Hinweise, was fehlt |
| `daten_vorbereiten.py` | Lernmaterial einlesen und nach Bereichen erfassen |
| `gespraeche_*.py`, `werkzeug_uebungen.py` | Lerngespräche erzeugen und vorbereiten |
| `dazulernen.py` | Neues Material nachtrainieren |
| `werkzeuge/` | Fähigkeiten der KI |
| `proben.txt` | Deine Wissensproben |
