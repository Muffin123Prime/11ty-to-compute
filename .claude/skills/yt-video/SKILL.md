---
name: yt-video
description: >-
  Baut ein komplettes YouTube-Video ohne Kamera: aus einem Storyboard werden
  Sprecherstimme, animierte Szenen, Untertitel, Soundeffekte und Musik, als
  langes Video (16:9) oder als Short (9:16), dazu das Thumbnail. Benutzen bei
  "mach ein Video", "erstelle ein 5-Minuten-Video", "produziere das Skript",
  "render das", "make a video", "mach daraus einen Short", "Thumbnail
  erstellen" und immer, wenn aus einem Skript eine fertige MP4 werden soll.
---

# yt-video

Aus Text wird eine fertige MP4. Du schreibst ein Storyboard (JSON), `studio.py` baut den Rest.

```bash
python3 studio.py check  storyboard.json                 # Länge schätzen, Fehler finden, nichts rendern
python3 studio.py build  storyboard.json -o out/         # langes Video, 1920x1080
python3 studio.py build  storyboard.json -o out/ --format short --scenes 3-6 --name short-1
python3 studio.py thumb  storyboard.json -o out/thumb.jpg
python3 studio.py voices --lang de                       # welche Stimme wird benutzt?
python3 audio.py  list                                   # alle Soundeffekte und Musikstile
```

Ergebnis in `out/`: `video.mp4`, `video.srt` (Untertitel zum Hochladen), `video.json` (Szenenzeiten).
Rendern dauert etwa doppelt so lang wie das Video. Ein 5-Minuten-Video braucht rund 10 Minuten:
im Hintergrund starten und nicht abbrechen.

## Ablauf

1. **Skript zuerst.** `/yt-script` schreibt es, `/yt-human` nimmt die KI-Floskeln raus.
2. **Storyboard schreiben** (unten). Eine Szene = ein Gedanke = 1 bis 3 gesprochene Sätze.
   Für 5 Minuten: etwa 700 bis 750 gesprochene Wörter in 35 bis 45 Szenen.
3. `check` laufen lassen. Passt die Länge nicht, Text kürzen oder ergänzen, nicht die Dauer erzwingen.
4. `build`. Danach **das Ergebnis ansehen**: aus `out/video.mp4` an fünf Stellen ein Bild ziehen
   (`ffmpeg -ss 12 -i out/video.mp4 -frames:v 1 bild.jpg`) und lesen. Abgeschnittener oder
   überlappender Text wird vor dem Hochladen behoben.
5. `thumb`, dann `/yt-seo` und `/yt-publish`.

## Storyboard

```json
{
  "title": "Arbeitstitel",
  "lang": "de",
  "channel": "Kanalname oben rechts",
  "music": "chill",
  "theme": { "accent": "#ff3d57", "accent2": "#ffb000" },
  "thumbnail": { "text": "HÖCHSTENS *VIER* WÖRTER", "badge": "3x", "tag": "kleine Zeile" },
  "scenes": [
    { "type": "title", "kicker": "Rubrik", "text": "Die *eine* Sache", "sub": "Unterzeile", "say": "Gesprochener Text." }
  ]
}
```

`say` ist das, was gesprochen wird. Es bestimmt die Länge der Szene und die Untertitel.
`*Wort*` färbt ein Wort in der Akzentfarbe (immer nur ein Wort pro Sternpaar).

| type | Felder | wofür |
| --- | --- | --- |
| `title` | `kicker`, `text`, `sub` | Einstieg, Kapitelanfang, eine starke Behauptung |
| `bullets` | `heading`, `items[]` (höchstens 4) | Aufzählung; jeder Punkt springt einzeln rein |
| `stat` | `value`, `prefix`, `unit`, `label`, `kicker` | eine Zahl, die hochzählt |
| `quote` | `text`, `by` | Merksatz, Zitat |
| `compare` | `heading`, `left{title,items[]}`, `right{title,items[],win}` | vorher/nachher, falsch/richtig |
| `bars` | `heading`, `data[{label,value}]`, `unit` | Balkendiagramm, Balken wachsen nacheinander |
| `image` | `src`, `caption`, `credit` | Bild mit langsamem Zoom, `credit` ist der Bildnachweis |
| `post` | `heading`, `platform`, `handle`, `text`, `stats` | was im Netz rumging, als Karte in eigenen Worten |
| `clip` | `src`, `start`, `end`, `audio_on` | Ausschnitt aus echtem Videomaterial |
| `globe` | `ort`, `text`, `kicker` | große Weltkugel dreht sich zum Ort, das Land wird babyblau, eine Nadel fällt |
| `outro` | `text`, `sub`, `button` | Schluss mit Abo-Knopf |

Jede Szene versteht außerdem: `source` (Quelle der Tatsache, steht klein unten links),
`bgImage` (Bild abgedunkelt im Hintergrund), `duration` (Sekunden
erzwingen), `captions: false`, `sfx: false` oder `sfx: "ding"`, `audio` (fertige Sprachdatei statt
`say` vertonen).

Für das ganze Video: `style` (`hell` ist Standard: weißer Grund, Schwarz,
Akzente in Babyblau, Weltkugel, Maskottchen; `dunkel` und `bunt` sind die älteren Fassungen), `music`
(`ambient`, `chill`, `drive`, `none`), `music_volume` (Standard 0.22), `sfx: false`,
`captions: false`, `theme` (`accent`, `accent2`, `bg`, `bg2`). Stil, Farbe und Musik stehen in
`youtube/kanal.json` und gehören in jedes Storyboard.

## Weltkugel: wo ist es passiert

Jede Meldung, die an einem Ort spielt, beginnt mit einer `globe`-Szene. Die Szenen danach bekommen
dasselbe `ort`: dann bleibt oben rechts eine kleine Kugel mit dem Ortsnamen stehen. Zwischen zwei
Orten dreht sich die Kugel vom alten zum neuen weiter.

```json
"orte": {"berlin": {"name": "Berlin", "lat": 52.52, "lon": 13.40, "land": "Deutschland"}},
"scenes": [{"type": "globe", "ort": "berlin", "text": "Hier ist es passiert", "say": "..."},
           {"type": "bullets", "ort": "berlin", "heading": "...", "items": ["..."], "say": "..."}]
```

Für ein ganzes Land reicht der Name: `"ort": "Japan"`. Die Namen stehen in `karte/laender.json`.
Koordinaten von Städten nachschlagen, nicht raten. Ohne festen Ort (Gaming, Musik) kein `ort`.
Auch `thumbnail` versteht `ort`.

## Maskottchen

Die blaue Figur gehört fest zum Kanal (`figur.js`, nach der Vorlage des Kanalinhabers). Sie winkt
bei Titel und Schluss, zeigt sonst auf den Inhalt, tippt bei neuen Punkten nach und nickt beim
Sprechen. Form und Farbe nicht ändern. `"maskottchen": false` schaltet sie ab, zum Beispiel bei
Meldungen über Tote oder Krieg, wo ein winkendes Männchen fehl am Platz ist.

## Vor dem Rendern ansehen

`python3 studio.py build storyboard.json -o out --bilder` macht in Sekunden ein Prüfbild je Szene.

## Bilder

```bash
python3 bilder.py suche "New Year fireworks" --max 8     # Treffer mit Lizenz
python3 bilder.py hole  "New Year fireworks" -o bilder/  # herunterladen, schreibt bilder/quellen.json
python3 bilder.py nachweis bilder/                       # Bildnachweis für die Beschreibung
```

Nur gemeinfreie, CC0- und CC-BY-Bilder von Wikimedia Commons (`--sa` nimmt auch CC BY-SA).
`credit` in der Szene und der Nachweis in der Beschreibung sind Pflicht. Jedes Bild vor dem
Einbauen ansehen: passt es wirklich zur Meldung, zeigt es keine erkennbaren Privatpersonen?

## Was automatisch passiert

- **Animationen:** jedes Element kommt einzeln ins Bild, Zahlen zählen hoch, Balken wachsen, der
  Hintergrund bewegt sich durchgehend, zwischen den Szenen wischt eine Farbfläche durchs Bild.
- **Soundeffekte:** Einschlag am Anfang, Whoosh bei jedem Szenenwechsel, Pop bei jedem Punkt, Ding
  bei Zahlen. Alle selbst erzeugt, also ohne Lizenzfragen.
- **Musik:** selbst erzeugt, wird leiser, sobald gesprochen wird.
- **Untertitel:** wortweise hervorgehoben. Das Timing wird aus der Wortlänge geschätzt, nicht gemessen.
- **Lautstärke:** auf -14 LUFS, YouTubes Zielwert.

## Gute Videos statt Folien

- Wechsle den Szenentyp. Nie drei `bullets` hintereinander.
- Die erste Szene ist das Versprechen des Titels, keine Begrüßung.
- Alle 20 bis 30 Sekunden etwas Neues fürs Auge: eine Zahl, ein Vergleich, ein Bild.
- Text im Bild wiederholt nicht wörtlich, was gesprochen wird. Im Bild steht das Stichwort.
- Zahlen nur, wenn sie stimmen. Beispielwerte heißen im Bild "Beispiel".
- Eigene Bilder und Clips machen den größten Unterschied. Liegen welche im Projekt, benutze sie.

## Shorts

Ein Short wird neu im Hochformat gerendert, nicht aus dem Querformat geschnitten, deshalb ist die
Schrift groß und nichts fehlt am Rand:

```bash
python3 studio.py build storyboard.json -o out/ --format short --scenes 2-4 --name short-1
```

Wähle Szenen, die ohne den Rest verständlich sind (siehe `/yt-shorts`), 15 bis 60 Sekunden.
Braucht der Short einen eigenen ersten Satz, schreib ein eigenes kleines Storyboard dafür.
Aus echtem Videomaterial schneidet `../yt-shorts/shorts.py`.

## Stimme

`studio.py` nimmt die beste Stimme, die eingerichtet ist, in dieser Reihenfolge:

1. `"audio": "datei.wav"` in der Szene: eine fertige Sprachdatei (siehe "Stimme über Speko")
2. `ELEVENLABS_API_KEY` + `ELEVENLABS_VOICE_ID`
3. `OPENAI_API_KEY`
4. `PIPER_MODEL=/pfad/stimme.onnx` (läuft offline, `pip install piper-tts`)
5. `espeak-ng` (klingt nach Roboter), `flite` (nur Englisch, klingt nach Roboter)
6. `silent`: **keine Stimme**. Das Video hat dann nur Musik, Effekte und Untertitel.

Schlüssel stehen in `~/.claude/youtube/.env`, in `youtube/.env` im Projekt oder als
Umgebungsvariable, nie im Storyboard und nie im Chat. Steht bei `build` "Stimme: silent", sag dem
Nutzer deutlich, dass das Video stumm ist, und lade es nicht als fertiges Video hoch.

### Stimme über Speko

Steht in `youtube/kanal.json` `"stimme": {"weg": "speko", ...}` und ist der Speko-Connector
verbunden, vertonst du jede Szene selbst:

1. Für jedes `say` einmal das Speko-Werkzeug zum Sprechen aufrufen: `text` (ohne die Sternchen),
   `intent: {"language": "de"}`, `voice` und `constraints.allowedProviders.tts` aus `kanal.json`.
   Eine Szene, ein Aufruf: so passt jede Datei genau zu ihrer Szene.
2. Das Ergebnis nennt eine gespeicherte Audiodatei. Kopiere sie als `stimme/szene-03.wav` neben das
   Storyboard und trage `"audio": "stimme/szene-03.wav"` in die Szene ein. `say` bleibt stehen,
   daraus kommen die Untertitel.
3. Jede Szene nur einmal vertonen und die Datei behalten: dieselbe Zeile klingt beim zweiten Mal
   anders, und jeder Aufruf kostet Guthaben (ein 5-Minuten-Video etwa 10 Cent bei 2,2 Cent pro
   1000 Zeichen). Nenne die Summe im Bericht.
4. Ist der Connector nicht da oder das Guthaben leer: sag es und bau mit der nächsten Stimme aus
   der Liste weiter.

Getestet sind `silent`, `flite` und fertige Audiodateien (auch eine deutsche von Speko).
ElevenLabs, OpenAI, Piper und espeak-ng sind eingebaut, aber nicht gegen den echten Dienst
gelaufen: beim ersten Mal das Ergebnis anhören.

## Nie

- Nie ein stummes Video als fertig ausgeben.
- Nie Zahlen, Zitate oder Quellen erfinden, damit eine Szene besser aussieht.
- Nie Bilder, Clips oder Musik aus dem Netz einbauen, deren Rechte nicht klar sind. Fremde
  TikTok-, Instagram- oder YouTube-Videos werden nie heruntergeladen oder eingeblendet.
