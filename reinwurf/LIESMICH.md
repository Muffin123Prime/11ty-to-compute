# Reinwurf

Datei reinwerfen, Website haben. Dein eigenes kleines Netlify, ohne Wasserzeichen.

## Online stellen

Eine Website muss auf einem Computer liegen, der immer an ist. Dafür gibt es zwei Wege.

### Weg 1: Cloudflare (kostenlos)

Einmal im Terminal, in diesem Ordner, mit [Node.js](https://nodejs.org) ab Version 22.13:

```
npm install
npx wrangler login
npm run deploy
npx wrangler secret put ADMIN_PASSWORT
npx wrangler secret put ADMIN_LINK
```

Danach gibt es zwei Adressen: `https://reinwurf.DEIN-NAME.workers.dev` für euch zum Anmelden und `https://seiten.DEIN-NAME.workers.dev/seitenname/` für die Websites. Die Trennung ist wichtig: So kann keine hochgeladene Seite an eure Konten.

Beim ersten Anmelden heißt der Admin `admin`, das Passwort ist `ADMIN_PASSWORT`. Reinwurf fragt dann gleich nach einem eigenen Namen und Passwort.

**Admin-Link:** `ADMIN_LINK` ist ein langer Zufallswert aus Buchstaben und Zahlen (mindestens 32 Zeichen). Damit öffnet `https://reinwurf.DEIN-NAME.workers.dev/#/chef/DEIN-ADMIN-LINK` den Admin-Bereich ohne Passwort. Wer den Link hat, darf alles, also gib ihn niemandem. Einen neuen machst du unter Admin → Überblick, der alte gilt dann nicht mehr. Wer das nicht will, lässt `ADMIN_LINK` weg.

**Admin-Passwort vergessen?** `ADMIN_PASSWORT` auf einen neuen Wert setzen (im Terminal wie oben oder im Cloudflare-Dashboard unter Settings → Variables and Secrets). Damit kommt der Admin wieder rein.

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

Mit [Node.js](https://nodejs.org) ab Version 22.13: `node src/node.js`, dann <http://localhost:3000> öffnen. Name und Passwort stehen im Terminal. Andere können die Seiten so nicht sehen.

## Leute dazuholen

Schick ihnen einfach die Adresse. Dort legt sich jeder selbst ein Konto an. Willst du das nicht, schließt du unter Admin → Überblick die Registrierung. Dann kommen neue Leute nur noch mit einem Einladungslink dazu, den du dort machst.

- **Nutzer** sehen und ändern nur ihre eigenen Seiten. Jeder hat 100 MB Platz.
- **Der Admin** sieht alle Leute, alle Seiten, alle Nachrichten und was zuletzt passiert ist. Er sieht auch, wie oft jede Seite angefragt wurde. Er kann Seiten und Konten sperren oder löschen, Speicherplatz ändern, weitere Admins ernennen und einen Link für ein neues Passwort erzeugen. Passwörter sieht auch er nicht.

Du bist verantwortlich für das, was unter deiner Adresse online steht. Bei offener Registrierung kann jeder etwas hochladen: Schau regelmäßig in den Admin-Bereich und nimm runter, was nicht dorthin gehört.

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

1. Als Admin bei der Seite unter Einstellungen → Eigene Domain eintragen.
2. Die Domain auf Reinwurf zeigen lassen:
   - Cloudflare: Die Domain muss in deinem Cloudflare-Konto liegen. Beim Worker `reinwurf` unter Settings → Domains & Routes → Add → Custom Domain eintragen.
   - Eigener Server: DNS-Eintrag vom Typ A auf die IP des Servers.

## Gut zu wissen

- Bei Cloudflare liegen alle Seiten unter einer gemeinsamen Adresse und teilen sich den Browser-Speicher (`localStorage`). Eine Seite könnte also lesen, was eine andere dort ablegt, und nach dem Entsperren auch passwortgeschützte Seiten im selben Browser. Für wirklich Vertrauliches nimm Weg 2, dort hat jede Seite ihre eigene Adresse.
- Beim Ausprobieren auf dem eigenen Rechner sind Panel und Seiten nicht getrennt. Lade so keine anderen Leute ein.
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
| `src/worker.js`, `src/seiten-worker.js` | Start bei Cloudflare: Panel und Seiten |
| `src/node.js` | Start auf eigenem Server |
| `public/_panel/` | die Oberfläche, ohne Framework und ohne Bauschritt |

Eingebunden sind [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) und die Schriften [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk) und [Unbounded](https://github.com/w3f/unbounded) (beide OFL).
