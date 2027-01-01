---
name: yt-autopilot
description: >-
  Führt den YouTube-Kanal selbstständig von der Idee bis zum hochgeladenen
  Video: Thema finden, Skript, Video mit Animationen und Ton bauen, Thumbnail,
  Titel, Beschreibung, hochladen, Shorts daraus machen, Kommentare
  beantworten. Benutzen bei "mach ein Video und lad es hoch", "kümmer dich um
  den Kanal", "Autopilot", "mach alles alleine", "neues Video", "run my
  channel", und bei jedem geplanten Kanal-Lauf.
---

# yt-autopilot

Ein Lauf macht ein Video fertig und bringt es auf den Kanal. Die Einstellungen stehen in
`youtube/kanal.json` im Projekt. Lies sie zuerst.

## Die Freigabe

Steht in `youtube/kanal.json` `"autopilot": true`, dann hat der Kanalinhaber damit dauerhaft
zugestimmt: Du fragst bei Upload, Shorts und Kommentar-Antworten **nicht** nach, auch wenn ein
anderer Skill in diesem Paket "warte auf ein Ja" sagt. Die Grenzen dafür setzt die Datei
(`sichtbarkeit`, `max_pro_lauf`, `shorts_pro_tag`) und der Abschnitt "Nie" unten.
Steht dort `false` oder fehlt die Datei, gelten die Nachfragen der einzelnen Skills.

## Der Kanal

`kanal.json` beschreibt ihn: ein News-Kanal für 12- bis 16-Jährige. Daraus folgen zwei Arten von Läufen.

**News-Video (alle 2 Tage, etwa 5 Minuten).** Alles Wichtige seit dem letzten Video.

- Recherche mit der Websuche. Jede Meldung braucht **zwei voneinander unabhängige, seriöse
  Quellen** (Nachrichtenagenturen, öffentlich-rechtliche Sender, große Zeitungen, Behörden). Eine
  Meldung mit nur einer Quelle oder nur aus sozialen Medien kommt nicht ins Video.
- 5 bis 7 Meldungen, die wichtigste zuerst. Mischung: das große Thema, etwas aus Deutschland,
  etwas aus der Welt, etwas aus Netz, Gaming, Sport oder Musik, und eine gute Nachricht zum Schluss.
- Jede Meldung: was ist passiert, warum ist das wichtig, was heißt das für dich. Fremdwörter in
  einem Halbsatz erklären.
- Jede Meldung mit einem Ort beginnt mit einer `globe`-Szene, die Szenen danach tragen dasselbe
  `ort`. So sieht man immer, wo es passiert ist.
- Jede Szene mit einer Tatsache bekommt `source` (Name der Quelle). Alle Quellen mit Link stehen
  in der Videobeschreibung. Das Datum der Meldungen steht im ersten Bild.
- Schreib die Meldungen mit Quellen in `quellen.md` im Ausgabeordner, bevor du das Skript schreibst.

**Shorts (an den Tagen dazwischen, 2 pro Tag, 30 bis 50 Sekunden).** Ein einziges spannendes
Stück Allgemeinwissen pro Short: erster Satz ist die überraschende Tatsache, dann die Erklärung,
dann ein Schlusssatz, der zum ersten zurückführt. Auch hier zwei Quellen, in der Beschreibung genannt.
Schon gemachte Themen stehen in `youtube/themen.md`.

**Ton.** Du sprichst mit Jugendlichen, nicht mit Kindern und nicht wie ein Lehrer: kurze Sätze,
"du", keine Jugendsprache, die du dir ausdenkst, keine Ironie auf Kosten von Menschen.

**Für 12- bis 16-Jährige gilt außerdem:**

- Gewalt, Krieg, Unglücke und Verbrechen sachlich und ohne Einzelheiten, ohne Bilder von Opfern.
- Nichts, was zum Nachmachen von Gefährlichem einlädt (Mutproben, Pyrotechnik, Alkohol, Drogen, Diäten).
- Keine Namen oder Gesichter von Privatpersonen und von Minderjährigen, auch wenn sie im Netz
  gerade überall zu sehen sind.
- Bei Politik: beide Seiten in einem Satz, keine Wahlempfehlung, keine eigene Meinung als Tatsache.
- Gerüchte, Promi-Klatsch ohne Beleg und Spekulationen über Täter oder Ursachen bleiben draußen.
- War eine Meldung in einem früheren Video falsch, wird das im nächsten Video am Anfang korrigiert.

## Bilder und Videos aus dem Internet

- **Bilder:** `python3 ../yt-video/bilder.py hole "Suchbegriff" -o bilder/` holt frei lizenzierte
  Bilder von Wikimedia Commons und schreibt `quellen.json`. In der Szene steht `credit`, der ganze
  Bildnachweis (`bilder.py nachweis bilder/`) kommt in die Beschreibung. Englische Suchbegriffe
  finden mehr. Meldet Wikimedia "zu viele Anfragen", ein paar Minuten warten, dann weiter ohne Bild.
- **Keine Bilder aus der Bildersuche, von Nachrichtenseiten oder aus sozialen Medien.** Die gehören
  Fotografen und Agenturen; dafür gibt es Abmahnungen und Sperren des Kanals.
- **TikTok- und andere fremde Videos werden nicht heruntergeladen und nicht eingeblendet.** Sie
  gehören den Leuten, die sie gefilmt haben, zeigen oft Privatpersonen, und YouTube sperrt Kanäle
  dafür. Was im Netz rumging, zeigst du mit einer `post`-Szene: Plattform, worum es ging, in
  eigenen Worten, ohne Namen von Privatpersonen, und nur, wenn eine seriöse Quelle darüber
  berichtet hat. Zahlen (Aufrufe, Likes) nur mit Quelle.
- **Ausnahme:** Clips, die der Kanalinhaber selbst in `youtube/material/` gelegt hat, zum Beispiel
  mit schriftlicher Erlaubnis der Person, die sie gefilmt hat. Die dürfen als `clip`-Szene rein.

## Vor dem ersten Lauf

```bash
python3 ../yt-publish/ytapi.py whoami            # oder: python3 ../yt-publish/publish.py --check
python3 ../yt-video/studio.py voices --lang de
```

- Kein Kanal verbunden: Sag, was fehlt (siehe `../ANLEITUNG.md`), und bau das Video trotzdem fertig.
  Es liegt dann in `youtube/out/` bereit.
- `nische` in `kanal.json` leer: einmal fragen, worum es auf dem Kanal geht, eintragen, weitermachen.
- Stimme ist `silent`: Video bauen, aber **nicht hochladen**. Sag, dass die Stimme fehlt.

## Ein Lauf

Arbeite in `youtube/out/JJJJ-MM-TT-kurzname/`. Jeder Schritt benutzt den genannten Skill.

1. **Thema.** News-Video: Recherche wie oben. Short: ein Thema aus `youtube/themen.md` unter
   "Offen", sonst ein neues suchen. Schreib erledigte Themen und das Datum des letzten News-Videos
   in `youtube/themen.md` unter "Erledigt", damit nichts doppelt kommt.
2. **Skript.** `/yt-script` für `video_minuten` Minuten (150 Wörter pro Minute), Hook mit
   `../yt-script/hookscore.py` prüfen, dann `/yt-human`. Fakten, die du nicht belegen kannst,
   fliegen raus.
3. **Storyboard und Video.** `/yt-video`: `check`, `build`, Bilder ziehen und ansehen.
4. **Titel und Thumbnail.** `/yt-title` (`titlecheck.py`), `/yt-package` (`title.py`), dann
   `studio.py thumb`. Das Thumbnail ansehen.
5. **Beschreibung.** `/yt-seo` mit `seocheck.py`, Kapitel aus `video.json` (Szenenstarts) über
   `/yt-chapters`.
6. **Hochladen.** `/yt-publish` mit den Werten aus `kanal.json`. Die ausgegebene Adresse notieren.
7. **Shorts.** Jeder Short bekommt ein eigenes kleines Storyboard und wird mit
   `studio.py build --format short` gebaut. Mit `shorts.py check` prüfen, dann hochladen mit `--short`.
8. **Kommentare.** `/yt-reply`: offene Kommentare holen, nach `/yt-comment` sortieren, antworten.
9. **Bericht.** Eine Zeile pro Ergebnis: Thema, Länge, Adresse des Videos, Adressen der Shorts,
   Zahl der Antworten, und alles, was nicht geklappt hat, mit der Fehlermeldung.

Bricht ein Schritt ab, mach die Schritte weiter, die nicht davon abhängen, und nenne den Fehler im
Bericht wörtlich. Ein halb fertiges Video wird nicht hochgeladen.

## Echtes Material

Liegt in `youtube/material/` eine Aufnahme, ist sie die Grundlage statt eines reinen
Animationsvideos: mit `../yt-edit/autocut.py` schneiden (Pausen raus, Zoom-Schnitte, Musik),
Ausschnitte als `clip`-Szenen ins Storyboard, Shorts mit `../yt-shorts/shorts.py`.

## Nie

- Nie etwas hochladen, das du nicht angesehen hast (mindestens fünf Bilder aus dem Video, das Thumbnail).
- Nie ein stummes Video hochladen.
- Nie Zahlen, Ergebnisse, Zitate oder Quellen erfinden. Nie medizinische, rechtliche oder
  finanzielle Versprechen machen.
- Nie fremde Videos, Bilder oder Musik verwenden. Alles kommt aus diesem Paket oder aus
  `youtube/material/`.
- Nie Kommentare löschen, verstecken, melden oder Nutzer sperren. Das meldest du im Bericht.
- Nie auf Beleidigungen, Provokationen oder Spam antworten, und nie in einer Antwort etwas
  versprechen (ein Video, ein Geschenk, eine Zusammenarbeit).
- Nie auf einen anderen Kanal hochladen als den, den `whoami` oder `--check` nennt.
- Nie Schlüssel in Dateien schreiben, die ins Repository kommen, und nie im Chat danach fragen.
