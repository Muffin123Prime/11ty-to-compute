// Baut aus server.mjs + index.html die eine Datei zum Weitergeben: briefarchiv.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const hier = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(hier, 'index.html'), 'utf8');
const server = fs.readFileSync(path.join(hier, 'server.mjs'), 'utf8');
const marke = 'const EINGEBETTET = null;';
if (!server.includes(marke)) throw new Error('Marke für die eingebettete Seite fehlt in server.mjs');
fs.writeFileSync(
  path.join(hier, 'briefarchiv.mjs'),
  server.replace(marke, () => `const EINGEBETTET = ${JSON.stringify(html)};`),
);
console.log('briefarchiv.mjs gebaut.');
