// Fertige Startpunkte. Jede Vorlage ist eine einzelne HTML-Datei, damit man
// sie im Editor ohne Vorwissen ändern kann.
const seite = (titel, stil, inhalt) => `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titel}</title>
<style>
* { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, sans-serif; line-height: 1.6; }
${stil}
</style>
</head>
<body>
${inhalt}
</body>
</html>
`;

export const VORLAGEN = [
  {
    name: "Link-Seite", text: "Alle deine Links auf einer Seite, zum Beispiel für die Insta-Bio.",
    html: seite("Meine Links", `body { background: #12324a; color: #fff; }
main { max-width: 420px; margin: 0 auto; padding: 64px 20px; text-align: center; }
.bild { width: 96px; height: 96px; margin: 0 auto 16px; border-radius: 50%; background: #ff8a5c; display: grid; place-items: center; font-size: 40px; font-weight: 700; color: #12324a; }
h1 { margin: 0; font-size: 28px; }
p { margin: 4px 0 32px; color: #b9d0df; }
a { display: block; padding: 16px; margin-bottom: 12px; border-radius: 12px; background: #fff; color: #12324a; font-weight: 600; text-decoration: none; }
a:hover { background: #ff8a5c; }`, `<main>
  <div class="bild">M</div>
  <h1>Dein Name</h1>
  <p>Ein Satz über dich</p>

  <!-- Hier deine Links eintragen -->
  <a href="https://instagram.com/">Instagram</a>
  <a href="https://youtube.com/">YouTube</a>
  <a href="mailto:du@example.de">E-Mail schreiben</a>
</main>`),
  },
  {
    name: "Über mich", text: "Eine einfache persönliche Seite mit Text und Projekten.",
    html: seite("Über mich", `body { background: #fff; color: #1c2b24; }
main { max-width: 680px; margin: 0 auto; padding: 72px 24px; }
h1 { font-size: clamp(36px, 8vw, 60px); line-height: 1.05; margin: 0 0 24px; letter-spacing: -0.02em; }
h2 { margin: 56px 0 8px; font-size: 22px; }
.gross { font-size: 21px; color: #43584d; }
.projekt { padding: 20px 0; border-top: 2px solid #1c2b24; }
.projekt h3 { margin: 0; }
.projekt p { margin: 4px 0 0; }
a { color: #0a7a4b; }`, `<main>
  <h1>Hallo, ich bin Dein Name.</h1>
  <p class="gross">Hier steht in zwei oder drei Sätzen, wer du bist und was du gerne machst.</p>

  <h2>Was ich mache</h2>
  <div class="projekt">
    <h3>Erstes Projekt</h3>
    <p>Kurz erklärt, worum es geht.</p>
  </div>
  <div class="projekt">
    <h3>Zweites Projekt</h3>
    <p>Kurz erklärt, worum es geht.</p>
  </div>

  <h2>Kontakt</h2>
  <p>Schreib mir an <a href="mailto:du@example.de">du@example.de</a>.</p>
</main>`),
  },
  {
    name: "Einladung", text: "Für Geburtstag oder Feier. Zusagen landen bei dir unter Nachrichten.",
    html: seite("Du bist eingeladen", `body { background: #ffe1ea; color: #5a0f2e; }
main { max-width: 560px; margin: 0 auto; padding: 72px 24px; }
h1 { font-size: clamp(44px, 12vw, 80px); line-height: 0.95; margin: 0 0 24px; letter-spacing: -0.03em; }
.wann { font-size: 22px; font-weight: 600; margin-bottom: 40px; }
label { display: block; font-weight: 600; margin-bottom: 16px; }
input, select, textarea { display: block; width: 100%; padding: 12px; margin-top: 4px; font: inherit; border: 2px solid #5a0f2e; border-radius: 10px; background: #fff; }
button { padding: 14px 28px; font: inherit; font-weight: 700; border: 0; border-radius: 10px; background: #5a0f2e; color: #fff; cursor: pointer; }`, `<main>
  <h1>Komm zur Party!</h1>
  <p class="wann">Samstag, 20. Juni um 19 Uhr<br>Musterstraße 1, Musterstadt</p>

  <!-- Antworten landen in Reinwurf unter "Nachrichten" -->
  <form method="post" action="_formular">
    <label>Dein Name <input name="Name" required></label>
    <label>Kommst du?
      <select name="Kommt"><option>Ja, klar</option><option>Leider nein</option></select>
    </label>
    <label>Noch was? <textarea name="Nachricht" rows="3"></textarea></label>
    <button>Abschicken</button>
  </form>
</main>`),
  },
  {
    name: "Kontaktformular", text: "Für kleine Läden und Vereine, mit Öffnungszeiten.",
    html: seite("Kontakt", `body { background: #f1f5f0; color: #1f2a1c; }
main { max-width: 900px; margin: 0 auto; padding: 64px 24px; display: grid; gap: 48px; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); }
h1 { font-size: 44px; line-height: 1.1; margin: 0 0 16px; }
label { display: block; font-weight: 600; margin-bottom: 16px; }
input, textarea { display: block; width: 100%; padding: 12px; margin-top: 4px; font: inherit; border: 1px solid #93a38d; border-radius: 6px; }
button { padding: 14px 28px; font: inherit; font-weight: 700; border: 0; border-radius: 6px; background: #2c5b1f; color: #fff; cursor: pointer; }`, `<main>
  <div>
    <h1>Schreib uns</h1>
    <p>Wir melden uns so schnell wie möglich.</p>
    <p><b>Geöffnet</b><br>Montag bis Freitag, 9 bis 18 Uhr</p>
    <p><b>Adresse</b><br>Musterstraße 1<br>12345 Musterstadt</p>
  </div>

  <!-- Antworten landen in Reinwurf unter "Nachrichten" -->
  <form method="post" action="_formular">
    <label>Name <input name="Name" required></label>
    <label>E-Mail <input name="E-Mail" type="email" required></label>
    <label>Nachricht <textarea name="Nachricht" rows="5" required></textarea></label>
    <button>Abschicken</button>
  </form>
</main>`),
  },
  {
    name: "Leere Seite", text: "Nur das Grundgerüst, für alle, die selbst schreiben wollen.",
    html: seite("Neue Seite", `main { max-width: 680px; margin: 0 auto; padding: 48px 24px; }`, `<main>
  <h1>Hallo!</h1>
</main>`),
  },
];
