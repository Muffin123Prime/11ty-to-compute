// Die wenigen Seiten, die Reinwurf Besuchern selbst zeigt. Bewusst neutral:
// kein Logo, kein Hinweis auf Reinwurf, kein Wasserzeichen.
import { endung, sicher } from "./werkzeug.js";

export function systemseite(titel, inhalt, status = 200, kopf = {}) {
  return new Response(
    `<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${sicher(titel)}</title><style>
:root{color-scheme:light dark}
body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.55 system-ui,sans-serif;background:light-dark(#f4f5f7,#14161a);color:light-dark(#16181d,#eceef2)}
main{width:min(34rem,100% - 3rem);padding:2rem 0}h1{font-size:1.7rem;line-height:1.2;margin:0 0 .6rem;text-wrap:balance}p{margin:0 0 1.2rem}
a{color:inherit}input,button{font:inherit;padding:.7rem .9rem;border-radius:8px;border:1px solid #8a90a0;box-sizing:border-box}
input{width:100%;margin:.4rem 0 .8rem;background:transparent;color:inherit}button{background:light-dark(#16181d,#eceef2);color:light-dark(#fff,#16181d);border:0;font-weight:600;cursor:pointer}
.warn{color:light-dark(#b3261e,#ff9d94)}ul{list-style:none;padding:0;margin:0}li{padding:.7rem 0;border-top:1px solid #8a90a055;overflow-wrap:anywhere}
img{max-width:100%;height:auto;display:block;border-radius:6px;margin-bottom:.4rem}
</style></head><body><main>${inhalt}</main></body></html>`,
    {
      status,
      headers: {
        "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
        "x-content-type-options": "nosniff", ...kopf,
      },
    },
  );
}

export const nichtGefunden = () =>
  systemseite("Nicht gefunden", `<h1>Diese Seite gibt es nicht</h1><p>Vielleicht ist die Adresse vertippt oder die Seite wurde entfernt.</p>`, 404);

export const nichtErreichbar = () =>
  systemseite("Nicht erreichbar", `<h1>Diese Seite ist gerade offline</h1><p>Sie wurde pausiert oder ist abgelaufen.</p>`, 410);

export const passwortSeite = (ziel, zurueck, hinweis = "", status = 401) =>
  systemseite("Passwort", `<h1>Diese Seite ist geschützt</h1>
<form method="post" action="${sicher(ziel)}"><input type="hidden" name="zurueck" value="${sicher(zurueck)}">
<label>Passwort<input type="password" name="passwort" required autofocus autocomplete="current-password"></label>
${hinweis ? `<p class="warn" role="alert">${sicher(hinweis)}</p>` : ""}<button>Öffnen</button></form>`, status);

export const danke = (zurueck) =>
  systemseite("Danke", `<h1>Danke, ist angekommen</h1><p>Deine Nachricht wurde verschickt.</p><p><a href="${sicher(zurueck)}">Zurück zur Seite</a></p>`);

// Für Uploads ohne index.html, etwa ein paar Fotos oder ein PDF.
export function dateiliste(name, dateien, basis) {
  const zeilen = dateien.slice(0, 500).map(({ pfad }) => {
    const url = sicher(`${basis}/${pfad.split("/").map(encodeURIComponent).join("/")}`);
    const bild = /^(png|jpe?g|gif|webp|avif|svg)$/.test(endung(pfad)) ? `<img src="${url}" alt="" loading="lazy">` : "";
    return `<li><a href="${url}">${bild}${sicher(pfad)}</a></li>`;
  });
  return systemseite(name, `<h1>${sicher(name)}</h1><ul>${zeilen.join("")}</ul>`);
}
