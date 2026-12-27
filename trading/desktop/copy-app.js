// Kopiert die Seite aus dem Ordner darüber in app/, damit Website und Desktop-App gleich sind.
const fs = require('fs'), path = require('path');
const out = path.join(__dirname, 'app');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const f of ['index.html', 'bot.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png']) {
  fs.copyFileSync(path.join(__dirname, '..', f), path.join(out, f));
}
