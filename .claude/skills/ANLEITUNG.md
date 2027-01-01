# YouTube-Paket: Anleitung

Dieses Paket macht aus einer Idee ein fertiges, hochgeladenes YouTube-Video. Es besteht aus 21
Skills im Ordner `.claude/skills/`. Claude lädt sie automatisch, sobald du in diesem Projekt eine
neue Sitzung startest.

## So benutzt du es

Schreib in eine neue Sitzung einfach, was du willst:

| du schreibst | was passiert |
| --- | --- |
| "Mach ein neues Video und lad es hoch" | der ganze Ablauf: Thema, Skript, Video, Thumbnail, Upload, Shorts, Kommentare |
| "Mach ein 5-Minuten-Video über ..." | Skript und fertiges Video mit Animationen, Stimme, Effekten und Musik |
| "Mach drei Shorts aus dem letzten Video" | hochkant neu gerendert, mit großen Untertiteln |
| "Schneide die Aufnahme in youtube/material" | Pausen raus, Zoom-Schnitte, Musik, Soundeffekte |
| "Antworte auf die Kommentare" | offene Kommentare lesen und beantworten |

Fertige Dateien liegen in `youtube/out/`. Eigene Aufnahmen, Bilder und Logos legst du in
`youtube/material/`. Themenwünsche schreibst du in `youtube/themen.md`.

## Einstellungen: `youtube/kanal.json`

| Feld | Bedeutung |
| --- | --- |
| `autopilot` | `true`: Claude lädt hoch und antwortet, ohne vorher zu fragen. `false`: Claude fragt jedes Mal. |
| `nische`, `zielgruppe` | Worum es geht und für wen: News für 12- bis 16-Jährige |
| `rhythmus` | alle 2 Tage ein News-Video, dazwischen 2 Shorts pro Tag |
| `video_minuten` | Länge der langen Videos |
| `shorts_pro_tag` | Wie viele Shorts an den Tagen dazwischen |
| `stil`, `theme`, `musik` | Aussehen: `hell` (Standard: Weiß, Schwarz, Babyblau), `dunkel` oder `bunt`, Akzentfarbe, Musik |
| `upload.sichtbarkeit` | `public`, `unlisted` oder `private` |
| `upload.weg` | `api` (direkt), `blotato` oder `auto` |
| `kommentare.max_pro_lauf` | Höchstzahl Antworten pro Lauf |
| `stimme` | Welche Sprecherstimme (voreingestellt: Speko, Stimme "Reinhard") |

## Einmal verbinden

Ohne diese Schritte baut Claude die Videos fertig, kann sie aber nicht hochladen.

### 1. Stimme

Voreingestellt ist dein Speko-Konto, das schon mit Claude verbunden ist. Ein 5-Minuten-Video
kostet dort etwa 10 Cent Guthaben. Nichts weiter zu tun, solange Guthaben da ist.

### 2. YouTube, Weg A: direkt und kostenlos

1. In der Google Cloud Console ein Projekt anlegen und "YouTube Data API v3" aktivieren.
2. Unter "Anmeldedaten" einen OAuth-Client vom Typ **"Fernseher und Geräte mit begrenzter
   Eingabe"** erstellen. Du bekommst eine Client-ID und einen Client-Schlüssel.
3. In den Einstellungen der Cloud-Umgebung (Umgebungsmenü in der Titelleiste der Sitzung, dann
   Bearbeiten) zwei Umgebungsvariablen eintragen: `YT_CLIENT_ID` und `YT_CLIENT_SECRET`.
   Außerdem müssen dort die Adressen `www.googleapis.com` und `oauth2.googleapis.com` erlaubt sein.
4. Neue Sitzung starten und schreiben: "Verbinde YouTube". Claude zeigt dir einen Code, den du auf
   google.com/device eingibst.
5. Claude legt danach die Datei `youtube/.env` an. Die Zeile `YT_REFRESH_TOKEN=...` daraus trägst
   du als dritte Umgebungsvariable ein. Die Datei wird nicht ins Repository übernommen.

**Wichtige Einschränkung von Google:** Solange dein API-Projekt nicht von Google geprüft ist,
werden alle darüber hochgeladenen Videos fest auf "privat" gestellt. Du müsstest sie dann in
YouTube Studio selbst freischalten, oder die Prüfung bei Google beantragen (kostenlos, dauert).
Kommentare lesen und beantworten geht auch ohne Prüfung.

### 3. YouTube, Weg B: über Blotato (kostet, dafür sofort öffentlich)

1. Bei Blotato ein Konto anlegen und deinen YouTube-Kanal verbinden.
2. `BLOTATO_API_KEY` und `BLOTATO_ACCOUNT_YOUTUBE` als Umgebungsvariablen eintragen und die
   Adresse `mcp.blotato.com` erlauben.

Blotato kann hochladen und planen, aber keine Kommentare beantworten und kein Thumbnail setzen.
Wer beides will, richtet beide Wege ein und lässt `upload.weg` auf `auto`.

## Schlüssel

Schlüssel gehören nie in den Chat und nie ins Repository. Sie stehen als Umgebungsvariable in der
Cloud-Umgebung oder lokal in `~/.claude/youtube/.env`.

## Bilder und fremde Videos

Bilder kommen von Wikimedia Commons, nur mit freier Lizenz, und der Bildnachweis steht in jeder
Videobeschreibung. Fremde TikTok-Videos blendet das Paket nicht ein: Sie gehören den Leuten, die
sie gefilmt haben, und YouTube sperrt Kanäle dafür. Was im Netz rumging, wird als Karte in eigenen
Worten gezeigt. Clips, für die du die Erlaubnis hast, legst du in `youtube/material/`; die werden
eingebaut.

## Was das Paket nicht kann

- Keine Realfilm-Aufnahmen erzeugen. Die Videos bestehen aus animierten Szenen, deinen Bildern und
  deinen Clips.
- Keine Herzen und keine angepinnten Kommentare (das erlaubt die YouTube-Schnittstelle nicht).
- Untertitel-Timing ist geschätzt, nicht gemessen. Bei sehr ungleichmäßig gesprochenem Text
  laufen die Wörter leicht vor oder nach.

## Wieder entfernen

```bash
rm -rf .claude/skills/yt-* .claude/skills/LIZENZEN .claude/skills/ANLEITUNG.md .claude/skills/HERKUNFT.md youtube
```
