# Eigene KI – komplett selbst gebaut, komplett offline

Eine Sprach-KI nach dem Transformer-Prinzip (dieselbe Bauart wie große Chat-KIs),
**von Grund auf selbst geschrieben**:

- eigener Tokenizer (`tokenizer.py`)
- eigenes neuronales Netz (`modell.py`)
- eigenes Training (`trainieren.py`)
- eigenes Chat-Programm und Browser-Oberfläche (`chatten.py`, `oberflaeche.py`)
- Dazulernen aus neuen Dateien (`dazulernen.py`)

Sie baut auf **keiner anderen KI** auf und lädt keine fremden Modelle. Am Anfang
weiß sie nichts. Alles, was sie kann, lernt sie aus dem Material, das **du** ihr gibst.
Kein Programm hier baut eine Verbindung ins Internet auf. Die Browser-Oberfläche läuft nur
auf `127.0.0.1`, also nur auf deinem eigenen Rechner.

Einzige Bausteine von außen sind **PyTorch** und **NumPy**. Das sind Rechen-Bibliotheken
(Mathe auf der Grafikkarte), keine KI-Modelle.

---

## Ehrlich: Was sie können wird

Wie gut die KI wird, hängt an drei Dingen: **Grafikkarte, Menge des Lernmaterials, Trainingszeit.**

| Größe    | Parameter  | Grafikkarte (VRAM) | Richtwert Training | Was du erwarten kannst |
|----------|-----------:|--------------------|--------------------|------------------------|
| `test`   | ~2 Mio.    | keine (CPU)        | Minuten            | Nur zum Ausprobieren, schreibt "codeähnliches" Zeug |
| `klein`  | ~30 Mio.   | ab 6–8 GB          | 1–2 Tage           | Richtige Python-Syntax, einfache Funktionen |
| `mittel` | ~95 Mio.   | ab 12 GB           | 3–7 Tage           | Brauchbare kurze Funktionen, versteht einfache Anfragen |
| `gross`  | ~320 Mio.  | ab 24 GB           | 2–4 Wochen         | Deutlich besser, kann einfache Aufgaben lösen und erklären |
| `riesig` | ~700 Mio.  | 48 GB / 2 Karten   | 1–2 Monate         | Das Beste, was zu Hause machbar ist |

Die Zeiten sind grobe Richtwerte für ein Training mit genug Material.

**Was sie nicht können wird:** das Niveau von ChatGPT oder Claude. Solche Modelle sind
etwa tausendmal größer und werden auf Tausenden Grafikkarten trainiert. Deine KI wird ein
kleiner, aber **echter und eigener** Helfer. Je mehr gutes Material und Zeit, desto besser.

Faustregel für das Material: Die KI sollte mindestens **20 Tokens pro Parameter** sehen.
1 GB Code ergibt etwa 300 Mio. Tokens.

- `klein` → ab ca. 2 GB Material
- `mittel` → ab ca. 6 GB
- `gross` → 20 GB und mehr

Weniger geht auch. Dann wiederholt sie das Material öfter und lernt es eher auswendig.

---

## 1. Einrichten (einmalig, auf deinem Rechner)

1. **Python 3.10 oder neuer** installieren (python.org). Unter Windows bei der Installation
   "Add Python to PATH" anhaken.
2. **PyTorch mit Grafikkarten-Unterstützung** installieren. Den passenden Befehl zeigt
   pytorch.org unter "Get Started". Für NVIDIA-Karten zum Beispiel:
   ```
   pip install torch --index-url https://download.pytorch.org/whl/cu124
   pip install numpy
   ```
3. Prüfen, ob die Grafikkarte erkannt wird:
   ```
   python -c "import torch; print(torch.cuda.is_available(), torch.cuda.get_device_name(0))"
   ```
   Steht da `True` und der Name deiner Karte, passt alles.

Ab hier brauchst du **kein Internet mehr**.

---

## 2. Lernmaterial sammeln

Alles in den Ordner `daten/` legen, auch mit Unterordnern. Benutzt werden Text- und
Code-Dateien (`.py`, `.js`, `.html`, `.md`, `.txt` und viele mehr).

Gute Quellen, alle von Menschen geschrieben:

- **Dein eigener Code** und Code, den du auf dem Rechner hast
- **Die Python-Standardbibliothek**: liegt schon auf deinem Rechner, im Ordner, den
  `python -c "import sysconfig; print(sysconfig.get_paths()['stdlib'])"` anzeigt
- **Installierte Pakete** (`site-packages`): auch viel echter Code
- **Open-Source-Projekte**: einmal mit `git clone` herunterladen, danach offline
- **Dokumentation** als Text, zum Beispiel die Python-Doku als Download
- **Deutsche Texte**, damit sie gut Deutsch kann: Bücher von Projekt Gutenberg,
  ein Wikipedia-Abzug (dumps.wikimedia.org)

Wenn du Material einmal herunterlädst, ist das keine Verbindung zu einer anderen KI.
Das sind nur Texte und Code von Menschen.

```
python daten_vorbereiten.py
```
Mehrere Ordner auf einmal: `python daten_vorbereiten.py --quelle daten --quelle D:/code`

---

## 3. Vortraining – die KI lernt Sprache und Code

```
python trainieren.py --groesse mittel
```

- Alle 250 Schritte wird geprüft und gespeichert (`modelle/basis.pt`).
- Der **Prüf-Fehler** sollte sinken. Ab etwa 2,0 schreibt sie ordentlichen Code, unter 1,5 wird es richtig gut.
- **Strg+C** beendet das Training und speichert den Stand.
- Weitermachen: `python trainieren.py --weiter`
- Mehr Schritte: `python trainieren.py --weiter --schritte 20000`
- Fehler "out of memory": kleinere `--batch` (z. B. `--batch 8`) und dafür größere `--akkum` (z. B. `--akkum 8`).
- Unter Linux mit Grafikkarte schneller: `--compile`

Ausprobieren, auch während des Trainings in einem zweiten Fenster:
```
python chatten.py --weiterschreiben
Du: def ist_primzahl(n):
```

---

## 4. Gesprächs-Training – die KI lernt zu antworten

Nach dem Vortraining kann sie nur "weiterschreiben". Damit sie auf Fragen antwortet, braucht
sie Beispielgespräche. Format: siehe `gespraeche/_vorlage.muster`.

**Automatisch aus Code** (tausende Gespräche, ohne fremde KI):
```
python gespraeche_aus_code.py --quelle daten
```
Daraus entstehen Paare wie "Schreibe eine Funktion, die …" mit dem echten Code als Antwort
und "Was macht dieser Code?" mit der echten Beschreibung als Antwort.

**Selbst geschrieben**: Je mehr eigene Gespräche du schreibst, desto mehr antwortet sie
so, wie du es willst. Das gilt auch für Persönlichkeit, Sprache und Stil. Lege dafür einfach
`.txt`-Dateien in `gespraeche/`.

```
python gespraeche_vorbereiten.py
python trainieren.py --modus chat
```
Ergebnis: `modelle/chat.pt`

---

## 5. Benutzen

Im Terminal:
```
python chatten.py
```

Im Browser:
```
python oberflaeche.py
```
Dann `http://127.0.0.1:7860` öffnen.

---

## 6. Dazulernen

1. Neue Dateien in `neu/` legen: Code, Texte oder Gespräche im Gesprächs-Format.
2. `python dazulernen.py`

Die KI trainiert mit dem neuen Material weiter. Dabei mischt sie altes Material dazu,
damit sie nichts vergisst. Vorher wird automatisch eine Sicherung angelegt
(`modelle/sicherung_…`). Die gelernten Dateien wandern nach `gelernt/`.

Wichtig: Sie lernt nicht *während* eines Gesprächs, sondern in diesem Lernschritt.
Genauso funktioniert das auch bei großen KIs.

---

## Wie das Ganze funktioniert (kurz)

1. **Tokenizer**: zerlegt Text in Stücke und gibt jedem eine Nummer. Er lernt selbst, welche
   Stücke häufig sind (z. B. `" return"`).
2. **Modell**: bekommt eine Folge von Nummern und sagt für jede Stelle voraus, welche Nummer
   als Nächstes kommt.
3. **Training**: Am Anfang rät das Modell zufällig. Bei jedem Schritt vergleicht es seine
   Vorhersage mit dem echten nächsten Token und stellt seine Millionen Zahlen (Parameter)
   ein kleines Stück besser ein. Nach Millionen solcher Schritte hat es Muster gelernt:
   Grammatik, Code-Struktur, Zusammenhänge.
4. **Antworten**: Das Modell sagt immer wieder das nächste Token voraus, bis es `<|ende|>` erzeugt.

| Datei | Aufgabe |
|---|---|
| `tokenizer.py` | Text ⇄ Zahlen, lernt seinen Wortschatz selbst |
| `modell.py` | Der Transformer (Attention, RoPE, RMSNorm, SwiGLU) |
| `daten_vorbereiten.py` | Lernmaterial einlesen und umwandeln |
| `trainieren.py` | Vortraining und Gesprächs-Training |
| `gespraeche_aus_code.py` | Übungsgespräche aus Code erzeugen |
| `gespraeche_vorbereiten.py` | Gespräche für das Training umwandeln |
| `chatten.py` | Chat im Terminal |
| `oberflaeche.py` | Chat im Browser (nur lokal) |
| `dazulernen.py` | Neues Material nachtrainieren |
| `gemeinsam.py` | Hilfsfunktionen |
