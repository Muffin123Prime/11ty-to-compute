# Herkunft und Prüfung

Zusammengestellt am 01.01.2027 von Claude in einer Claude-Code-Cloud-Sitzung. Das Paket besteht
aus drei fremden Skill-Sammlungen (alle MIT-Lizenz, Texte in `LIZENZEN/`) und eigenem Code.

## Übernommen

| Quelle | Stand | was daraus kommt |
| --- | --- | --- |
| `Jakeschincariol/youtube-agent-skill` | a2feb21 (16.09.2026) | Ursprung von yt-script, yt-package, yt-edit (`deadair.py`), yt-comment, yt-plan, yt-viral, yt-retention, yt-shorts, yt-seo, yt-chapters, yt-audit |
| `nessalazne/youtube-agent-skill` | 68083a8 (28.09.2026) | dieselben elf in der dort erweiterten Fassung, dazu yt-publish (`publish.py`, Blotato) und `yt-fetch/channel.py`, `yt-fetch/transcript.py` |
| `pedrambuilds/youtube-agent-skill` | 81ff0e0 (14.12.2026) | yt-hook, yt-title, yt-thumb, yt-human, yt-ideas, yt-stats, yt-reply, dazu `yt-shorts/shorts.py`, `yt-seo/seocheck.py`, `yt-retention/drops.py` (dort `retention.py`) |

Geändert an den übernommenen Dateien: Pfade auf `../yt-fetch/`, in fünf `SKILL.md` ein Abschnitt
"Autopilot" und Hinweise auf die neuen Werkzeuge, in `publish.py` eine Zeile, die zusätzlich
`youtube/.env` im Projekt liest. Die Python-Werkzeuge sind sonst unverändert.

## Selbst geschrieben

| Datei | Zweck |
| --- | --- |
| `yt-video/studio.py` | Storyboard zu fertigem Video: Stimme, Szenen, Untertitel, Ton, Thumbnail |
| `yt-video/render.cjs`, `yt-video/scene.html` | animierte Szenen Bild für Bild rendern (Playwright/Chromium, ffmpeg) |
| `yt-video/figur.js` | Maskottchen (nachgezeichnet nach dem Bild des Kanalinhabers) und Weltkugel |
| `yt-video/karte/` | fremd: Natural Earth über world-atlas, d3-geo, topojson-client (ISC), siehe `karte/LIZENZ.txt` |
| `yt-video/bilder.py` | frei lizenzierte Bilder von Wikimedia Commons suchen und laden, mit Bildnachweis |
| `yt-video/audio.py` | Soundeffekte und Musik berechnen (numpy), Musik unter Sprache absenken |
| `yt-edit/autocut.py` | echte Aufnahmen schneiden: Pausen, Zoom-Schnitte, Musik, Effekte |
| `yt-publish/ytapi.py` | YouTube Data API: verbinden, hochladen, Thumbnail, Kommentare, antworten |
| `yt-video/SKILL.md`, `yt-autopilot/SKILL.md` | Anleitungen für Claude |

## Was geprüft wurde

* Fremder Code: alle Python-Dateien nach Netz- und Prozessaufrufen durchsucht. Netz benutzen nur
  `publish.py` (mcp.blotato.com), `channel.py` (www.googleapis.com) und `transcript.py` (über das
  Paket youtube-transcript-api). `shorts.py` und `thumbs.py` starten ffmpeg und einen Browser.
  Vollständig gelesen: `publish.py` und `shorts.py`. Die übrigen nur durchsucht und einmal ausgeführt.
* `studio.py build`: Demo mit 7 Szenen (53 s) mit deutscher Stimme aus Speko-Dateien; dasselbe
  hochkant als Short; ein Lauf mit 37 Szenen und 4:36 Minuten (8,5 Minuten Rechenzeit auf 4 Kernen,
  95 MB, Bild und Ton gleich lang). Einzelbilder aus den Ergebnissen angesehen: kein abgeschnittener
  oder überlappender Text. Szenentypen `image` und `clip` mit Testbild und Testclip.
* `studio.py thumb`: mit Kreis-Plakette und mit Bild, lange Wörter werden verkleinert statt abgeschnitten.
* `autocut.py`: Testaufnahme mit drei Pausen, 14,0 s werden 10,0 s, mit Musik und Effekten.
* `shorts.py`: Ausschnitt 20 s, 1080x1920, 14 Untertitel eingebrannt, `check` ok.
* `ytapi.py`: `whoami`, `upload` (in Teilen, mit Thumbnail), `comments`, `reply` und die
  Fehlermeldungen gegen einen nachgebauten Test-Server.
* Übernommene Werkzeuge an den neuen Orten einmal gestartet: `hookscore.py`, `title.py`,
  `titlecheck.py`, `seocheck.py`, `drops.py`, `outliers.py`, `deadair.py`, `chapters.py`,
  `publish.py --dry-run`.

* Schlichter Stil (Standard seit dem zweiten Umbau am 01.01.2027), `post`-Szene, Quellenzeile und
  Bildnachweis: Testvideo quer und hochkant gebaut, Einzelbilder angesehen.
* Heller Stil mit Weltkugel und Maskottchen (jetzt Standard): Video und Short von 42,5 s mit
  Sprecherstimme gebaut, alle Szenentypen in beiden Formaten als Einzelbild angesehen.
* `bilder.py`: eine Suche mit Download eines gemeinfreien Bildes (2560x1920) hat geklappt. Wikimedia
  hat aus dieser Cloud-Umgebung aber mehrfach mit "zu viele Anfragen" abgelehnt; das Werkzeug wartet
  und versucht es erneut, kann aber trotzdem leer ausgehen.

## Was nicht geprüft ist

* Kein einziger echter Upload und keine echte Kommentar-Antwort: in dieser Sitzung war kein
  YouTube-Kanal verbunden. `ytapi.py auth` (Anmeldung mit Gerätecode) lief nie gegen Google.
* `publish.py` lief nie gegen Blotato.
* Die Stimmen ElevenLabs, OpenAI, Piper und espeak-ng liefen nie gegen den echten Dienst.
* Der Ton wurde gemessen (Pegel, Lautheit, Sprache beginnt zur richtigen Zeit), aber nicht angehört.
* `thumbs.py`, `swipe.py`, `humanizer.py`, `channel.py` und `transcript.py` wurden nicht mit echten
  Daten ausprobiert.
* Kein vollständiger Autopilot-Lauf von Thema bis Upload, und noch kein echtes News-Video mit Recherche.
