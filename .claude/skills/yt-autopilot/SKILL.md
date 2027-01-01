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
(`sichtbarkeit`, `max_pro_lauf`, `shorts_pro_video`) und der Abschnitt "Nie" unten.
Steht dort `false` oder fehlt die Datei, gelten die Nachfragen der einzelnen Skills.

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

1. **Thema.** `/yt-ideas` oder `/yt-viral` mit `../yt-fetch/channel.py`. Kein API-Schlüssel da:
   nimm das nächste Thema aus `youtube/themen.md`, oder leite eines aus `nische` ab. Schreib das
   gewählte Thema in `youtube/themen.md` unter "Erledigt", damit nichts doppelt kommt.
2. **Skript.** `/yt-script` für `video_minuten` Minuten (150 Wörter pro Minute), Hook mit
   `../yt-script/hookscore.py` prüfen, dann `/yt-human`. Fakten, die du nicht belegen kannst,
   fliegen raus.
3. **Storyboard und Video.** `/yt-video`: `check`, `build`, Bilder ziehen und ansehen.
4. **Titel und Thumbnail.** `/yt-title` (`titlecheck.py`), `/yt-package` (`title.py`), dann
   `studio.py thumb`. Das Thumbnail ansehen.
5. **Beschreibung.** `/yt-seo` mit `seocheck.py`, Kapitel aus `video.json` (Szenenstarts) über
   `/yt-chapters`.
6. **Hochladen.** `/yt-publish` mit den Werten aus `kanal.json`. Die ausgegebene Adresse notieren.
7. **Shorts.** `shorts_pro_video` Stück mit `studio.py build --format short --scenes ...`, Auswahl
   nach `/yt-shorts`. Jeden mit `shorts.py check` prüfen, dann hochladen mit `--short`.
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
