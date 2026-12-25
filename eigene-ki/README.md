# Meine KI – komplett selbst gebaut, komplett offline

Eine Sprach-KI nach dem Transformer-Prinzip (dieselbe Bauart wie große Chat-KIs),
**von Grund auf selbst geschrieben**. Sie baut auf **keiner anderen KI** auf und
lädt keine fremden Modelle. Am Anfang weiß sie nichts. Alles, was sie kann, lernt
sie aus dem Material, das **du** ihr gibst. Sie hat auch keine eingebauten Regeln
und keine vorgegebene Persönlichkeit. Sie wird so, wie das Material ist, aus dem sie lernt.

- **Installationsdatei** `MeineKI-Setup.exe`: herunterladen, doppelklicken, fertig
- **Desktop-App** (eigenes Fenster) und **im Browser** nutzbar
- **Keine Anmeldung.** Sie ist nur für dich und läuft nur auf deinem PC.
- **Ein Knopf zum Lernen:** Dateien hinzufügen (Büroklammer), **Jetzt lernen** klicken
- **Wissen sehen:** pro Themenbereich, wie gut sie ihn kann und was ihr noch fehlt
- **Lernmaterial in Gigabytes:** Ordner anmelden oder Dateien hinzufügen (auch Word, PDF)
- **Lernt aus deinen Korrekturen** im Chat
- **Ändert ihre eigene App**, wenn du es ihr sagst (Knöpfe, Farbe, hell/dunkel …), sobald sie es gelernt hat
- **Werkzeuge:** Grundlage für später (PC steuern, Browser, …), wie bei Claude oder ChatGPT

Von außen kommen nur **PyTorch**, **NumPy** und **pypdf** (Rechen- und Lese-Bibliotheken, keine KI).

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

## 1. Installieren

**Windows:** `MeineKI-Setup.exe` doppelklicken, "Weiter", warten, "Fertig stellen".

- Python ist schon drin, du musst nichts anderes installieren.
- Die Installation lädt einmal **PyTorch** herunter, passend zu deiner Grafikkarte
  (mit NVIDIA-Karte etwa 2-3 GB). Danach braucht die KI **kein Internet mehr**.
- Installiert wird nach `%LOCALAPPDATA%\MeineKI`, ohne Administrator-Rechte.
- Verknüpfungen: Desktop und Startmenü ("Meine KI", "Meine KI im Browser", "Meine KI entfernen").
- **Update:** einfach eine neuere `MeineKI-Setup.exe` installieren. Gelerntes, Modelle und
  Lernmaterial bleiben erhalten.
- Windows zeigt beim ersten Mal vielleicht eine blaue Warnung (die Datei ist nicht signiert):
  "Weitere Informationen", dann "Trotzdem ausführen".

Den Installer selbst bauen (unter Linux): `installer/bauen.sh` (braucht `makensis`, also `apt install nsis`).

**Ohne Installer** (Linux/Mac oder von Hand): `pip install torch numpy pypdf`, dann `python desktop.py`
(oder `python app.py` für den Browser). Unter Windows macht `Einrichten.bat` das automatisch.

## 2. So benutzt du sie

1. **Dateien hinzufügen:** Büroklammer neben dem Eingabefeld, oder Dateien und Ordner einfach ins
   Fenster ziehen. Für riesige Sammlungen: Einstellungen, "Lernmaterial", Ordner anmelden
   (dann wird nichts kopiert).
2. **Jetzt lernen** klicken. Unten siehst du den Fortschritt und die Restzeit. Sie macht alles allein:
   - Material einlesen (nur Neues)
   - Lesen lernen: beim ersten Mal von null. Die Gehirngröße wird passend zu Grafikkarte und
     Materialmenge gewählt.
   - Lerngespräche zusammenstellen: aus Code, Werkzeug-Übungen und deinen gemerkten Antworten
   - Antworten lernen
3. **Chatten.** Unter jeder Antwort gibt es:
   - **Gut so, merken:** Die Antwort wird gespeichert.
   - **Korrigieren:** Du schreibst, wie die Antwort hätte lauten sollen.

   Beides lernt sie beim nächsten "Jetzt lernen".

Mit **Anhalten** stoppst du das Lernen. Beim nächsten "Jetzt lernen" macht sie dort weiter.
Du kannst nebenbei weiterchatten. Die App nimmt immer den neuesten gelernten Stand.

**Was sie weiß** (links unten): Gesamtstand, was ihr noch fehlt, wie gut sie welchen Bereich kann
(gemessen an Prüfmaterial, das sie nie gelernt hat), die Entwicklung und Probe-Aufgaben "früher und jetzt".

**Einstellungen** (links unten):
- Aussehen: Farbe, hell/dunkel, Schriftgröße, eigene Knöpfe, rückgängig machen
- Lernmaterial-Ordner
- Kreativität und Länge der Antworten
- Werkzeuge
- Für Profis: Lernkurve und Protokoll

### Sie ändert ihre eigene App

Das Werkzeug `oberflaeche` erlaubt ihr, die App zu verändern: Knöpfe unten hinzufügen und entfernen,
Farbe, hell/dunkel, Titel, Schriftgröße, rückgängig. Übungsgespräche dafür lernt sie bei jedem
"Jetzt lernen" automatisch mit. Wie zuverlässig sie es kann, hängt von ihrer Größe und ihrem Training ab.
Alles lässt sich in den Einstellungen rückgängig machen oder zurücksetzen.

Die Änderungen stehen in `anpassungen.json`. Neuen Programmcode für die App schreibt sie nicht.
Das schafft ein selbst trainiertes Modell dieser Größe nicht zuverlässig, und es wäre riskant.

### Updates (automatisch)

Beim Öffnen schaut die App kurz nach, ob es eine neuere Programmversion gibt
(`manifest.json` im GitHub-Repository), und ersetzt geänderte Programmdateien. Jede Datei wird
mit ihrer Prüfsumme kontrolliert. Es wird **nur Programmcode geladen**: deine KI, ihr Wissen,
Lernmaterial und Chats verlassen nie den PC. Ohne Internet startet sie ganz normal.
Abschalten kannst du das in den Einstellungen unter "Updates".

### Dieselbe KI auf einem anderen PC

Einstellungen, "Auf einen anderen PC mitnehmen", **Sicherung speichern**. Die Datei landet im
Download-Ordner. Auf dem anderen PC Meine KI installieren und **Sicherung laden**. Dabei kommen mit:
Gehirn, Wissen, Chats, gemerkte Antworten und Aussehen, auf Wunsch auch das Lernmaterial.

Die Chats liegen auf dem PC in `arbeit/chats.json`, nicht im Browser. So sind sie im App-Fenster
und im Browser gleich und stecken in der Sicherung.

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

Jede Datei in `werkzeuge/` ist eine Fähigkeit. Mitgeliefert sind `rechnen` (rechnet genau),
`uhrzeit` und `oberflaeche` (ändert die eigene App, siehe oben).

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
python lernen.py                      # dasselbe wie der Knopf "Jetzt lernen"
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
