# Reinwurf

Datei reinwerfen, Website haben. Dein eigenes kleines Netlify, ohne Wasserzeichen.

## Online stellen

Eine Website muss auf einem Computer liegen, der immer an ist. Dafür gibt es zwei Wege.

### Weg 1: Cloudflare (kostenlos, ohne Vorwissen)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Muffin123Prime/11ty-to-compute/tree/main/reinwurf)

1. Auf den Knopf klicken und bei Cloudflare anmelden.
2. GitHub verbinden, wenn Cloudflare danach fragt. Es legt dort eine eigene Kopie von Reinwurf an.
3. Bei `ADMIN_PASSWORT` ein eigenes Passwort mit mindestens 10 Zeichen eintragen. `bitte-aendern` lehnt Reinwurf ab.
4. Auf „Deploy“ klicken und kurz warten.

Danach läuft Reinwurf unter `https://reinwurf.DEIN-NAME.workers.dev`, deine Seiten unter `https://reinwurf.DEIN-NAME.workers.dev/seitenname/`.

Passwort vergessen? Im Cloudflare-Dashboard beim Worker unter Settings → Variables and Secrets ein neues `ADMIN_PASSWORT` setzen.

Grenzen im Gratis-Tarif (Stand Dezember 2026): 1 GB Speicher, 100.000 Anfragen am Tag, 25 MB pro Datei. Jedes Bild und jede CSS-Datei zählt als eine Anfrage. Ist das Tageslimit erreicht, sind die Seiten bis zum nächsten Tag (0 Uhr UTC) nicht erreichbar.

### Weg 2: Eigener Server (ganz unabhängig)

Du brauchst einen gemieteten Server mit Docker und eine eigene Domain.

1. Bei der Domain zwei DNS-Einträge vom Typ A auf die IP des Servers setzen: einen für `example.de`, einen für `*.example.de`.
2. Diesen Ordner auf den Server kopieren und darin eine Datei `.env` anlegen:
   ```
   ADMIN_PASSWORT=dein-langes-passwort
   SEITEN_DOMAIN=example.de
   ```
3. `docker compose up -d --build`

Reinwurf liegt dann auf `https://example.de`, jede Seite bekommt ihre eigene Adresse wie `https://hochzeit.example.de`. Die https-Zertifikate kommen automatisch.

### Nur ausprobieren

Mit [Node.js](https://nodejs.org) ab Version 22.13: `node src/node.js`, dann <http://localhost:3000> öffnen. Das Passwort steht im Terminal. Andere können die Seiten so nicht sehen.

## Was es kann

- **Reinwerfen:** HTML-Datei, Ordner, ZIP, Fotos oder PDF. Findet bei Projekten den fertigen `dist`- oder `build`-Ordner selbst.
- **Code einfügen**, etwa aus einem KI-Chat, oder mit einer von fünf Vorlagen anfangen
- **Link, QR-Code und Teilen** direkt nach dem Hochladen
- **Im Browser bearbeiten**, ohne Extra-Programm
- **Versionen:** die letzten 20 Stände, mit einem Klick zurück
- **Formulare:** `<form method="post" action="_formular">` genügt, Antworten landen unter „Nachrichten“. Ein verstecktes Feld `_honig` fängt Bots, `_weiter` nennt die Seite nach dem Abschicken.
- **Aufrufe zählen**, ohne Cookies und ohne Besucher zu verfolgen
- **Passwort, Pause und Ablaufdatum** pro Seite
- **Eigene Domain** pro Seite
- **Alles mitnehmen:** jede Seite oder alle zusammen als ZIP

## Eigene Domain für eine Seite

1. Im Panel bei der Seite unter Einstellungen → Eigene Domain eintragen.
2. Die Domain auf Reinwurf zeigen lassen:
   - Cloudflare: Die Domain muss in deinem Cloudflare-Konto liegen. Beim Worker unter Settings → Domains & Routes → Add → Custom Domain eintragen.
   - Eigener Server: DNS-Eintrag vom Typ A auf die IP des Servers.

## Gut zu wissen

- **Wirf nur Dateien rein, denen du vertraust.** Unter `workers.dev` teilen sich Panel und Seiten eine Adresse. Deine Anmeldung gilt deshalb nur im jeweiligen Tab und deine Seiten öffnen sich in einem neuen. Tipp die Adresse einer fremden Seite nicht in den Tab, in dem du angemeldet bist. Mit eigenen Adressen pro Seite (Weg 2) entfällt das.
- Aus demselben Grund teilen sich alle Seiten unter `workers.dev` den Browser-Speicher (`localStorage`). In der Vorschau im Panel ist er gesperrt, unter dem richtigen Link geht er.
- Es laufen fertige Websites, also HTML, CSS und JavaScript im Browser. PHP, Datenbanken und eigene Server-Programme laufen nicht.
- Wer Namen oder E-Mails per Formular sammelt, braucht in der Regel eine Datenschutzerklärung und ein Impressum.
- Sicherung auf dem eigenen Server: den Datenspeicher `daten` kopieren, während Reinwurf gestoppt ist.

## Für Entwickler

`npm test` prüft den Server, `npm run dev` startet die Cloudflare-Fassung lokal (vorher `.dev.vars.example` nach `.dev.vars` kopieren und das Passwort ändern).

| Datei | Aufgabe |
| --- | --- |
| `src/app.js` | verteilt jede Anfrage: Panel, Schnittstelle oder Seite |
| `src/zustellung.js` | liefert Seiten aus, Passwortschutz, Formulare |
| `src/api.js` | Schnittstelle für das Panel |
| `src/speicher.js` | alle Daten in SQLite |
| `src/worker.js`, `src/node.js` | Start bei Cloudflare oder auf eigenem Server |
| `public/_panel/` | die Oberfläche, ohne Framework und ohne Bauschritt |

Eingebunden sind [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) und die Schrift [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk) (OFL).
