// Liefert die hochgeladenen Seiten an Besucher aus.
import { Fehler, gleich, hmac, lesen, passwortStimmt, typ } from "./werkzeug.js";
import { danke, dateiliste, nichtErreichbar, nichtGefunden, passwortSeite } from "./systemseiten.js";

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|curl|wget|python/i;
const NACHRICHTEN_MAX = 1000;

export const online = (s) => !!s.version && !s.pause && !s.sperre && !s.besitzer_gesperrt && !(s.ablauf && s.ablauf < Date.now());

/**
 * @param basis "" wenn die Seite eine eigene Adresse hat, sonst "/name"
 */
export async function zustellen({ speicher, seite, basis, pfad, request, url, ip }) {
  if (!online(seite)) return nichtErreichbar();

  if (seite.passwort) {
    const keks = `zugang_${seite.id}`;
    // Der Passwort-Hash steckt mit drin: Neues Passwort, alte Zugänge weg.
    const soll = await hmac(speicher.geheimnis, `zugang:${seite.id}:${seite.passwort}`);
    if (pfad === "_zugang" && request.method === "POST")
      return entsperren({ speicher, seite, basis, request, url, ip, keks, soll });
    const ist = new RegExp(`(?:^|;\\s*)${keks}=([a-f0-9]+)`).exec(request.headers.get("cookie") ?? "")?.[1];
    if (!ist || !(await gleich(ist, soll))) return passwortSeite(`${basis}/_zugang`, pfad);
  }

  if (pfad === "_formular" && request.method === "POST") return formular({ speicher, seite, basis, request, ip });
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response("Nicht erlaubt", { status: 405, headers: { allow: "GET, HEAD" } });

  let fund = null;
  let status = 200;
  const kandidaten = pfad === "" || pfad.endsWith("/") ? [`${pfad}index.html`] : [pfad, `${pfad}.html`];
  for (const k of kandidaten) if ((fund = speicher.datei(seite.version, k))) break;
  if (!fund && pfad && !pfad.endsWith("/") && speicher.datei(seite.version, `${pfad}/index.html`))
    return umleiten(`${basis}/${pfad.split("/").map(encodeURIComponent).join("/")}/${url.search}`);
  if (!fund && pfad === "") {
    const liste = dateiliste(seite.name, speicher.dateien(seite.version), basis);
    if (request.method === "GET") besuch(speicher, seite, "/", request, url);
    return liste;
  }
  // Einzelseiten-App: Unbekannte Adressen (ohne Dateiendung) bekommt die App selbst.
  if (!fund && seite.spa && !/\.[a-z0-9]+$/i.test(pfad)) fund = speicher.datei(seite.version, "index.html");
  if (!fund) {
    fund = speicher.datei(seite.version, "404.html");
    status = 404;
  }
  if (!fund) return nichtGefunden();

  const contentType = typ(fund.pfad);
  const istHtml = contentType.startsWith("text/html");
  if (istHtml && status === 200 && request.method === "GET") besuch(speicher, seite, `/${fund.pfad}`, request, url);
  return ausliefern({ speicher, seite, basis, request, fund, status, contentType, istHtml });
}

const umleiten = (ziel, status = 302, kopf = {}) =>
  new Response(null, { status, headers: { location: ziel, "cache-control": "no-store", ...kopf } });

function besuch(speicher, seite, pfad, request, url) {
  if (url.searchParams.has("_vorschau") || request.headers.has("range")) return;
  if (/prefetch|prerender/.test(request.headers.get("sec-purpose") ?? "")) return;
  if (BOT.test(request.headers.get("user-agent") ?? "bot")) return;
  // Zählen darf nie dazu führen, dass eine Seite nicht ausgeliefert wird.
  try {
    speicher.zaehlen(seite.id, pfad.replace(/(^|\/)index\.html$/, "$1").slice(0, 200));
  } catch (e) {
    console.error("Zählen fehlgeschlagen:", e);
  }
}

async function ausliefern({ speicher, seite, basis, request, fund, status, contentType, istHtml }) {
  // Liegt die Seite unter /name/, würde "/bild.png" ins Leere zeigen.
  // Solche Verweise bekommen beim Ausliefern den Namen vorangestellt.
  const umschreiben = istHtml && basis && fund.bytes < 3 * 1024 * 1024;
  const kopf = new Headers({
    "content-type": contentType,
    "x-content-type-options": "nosniff",
    etag: `"${fund.hash.slice(0, 32)}${umschreiben ? `-${seite.name}` : ""}"`,
    "cache-control": seite.passwort ? "private, no-cache" : "public, max-age=0, must-revalidate",
  });
  if (!seite.passwort) kopf.set("access-control-allow-origin", "*");

  if (status === 200 && (request.headers.get("if-none-match") ?? "").includes(kopf.get("etag")))
    return new Response(null, { status: 304, headers: kopf });

  if (umschreiben) {
    const text = await speicher.text(fund.hash, fund.bytes);
    const muster = new RegExp(`(\\s(?:href|src|action|poster|data-src)\\s*=\\s*["'])/(?!/|${seite.name}/)`, "gi");
    return new Response(request.method === "HEAD" ? null : text.replace(muster, `$1${basis}/`), { status, headers: kopf });
  }

  // Teilstücke, ohne die Videos auf iPhones nicht abspielen.
  kopf.set("accept-ranges", "bytes");
  let [von, bis] = [0, fund.bytes - 1];
  const bereich = status === 200 && /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
  if (bereich && (bereich[1] || bereich[2])) {
    if (bereich[1]) {
      von = Number(bereich[1]);
      if (bereich[2]) bis = Math.min(bis, Number(bereich[2]));
    } else von = Math.max(0, fund.bytes - Number(bereich[2]));
    if (von > bis) {
      kopf.set("content-range", `bytes */${fund.bytes}`);
      return new Response(null, { status: 416, headers: kopf });
    }
    kopf.set("content-range", `bytes ${von}-${bis}/${fund.bytes}`);
    status = 206;
  }
  kopf.set("content-length", String(bis - von + 1));
  const leer = request.method === "HEAD" || fund.bytes === 0;
  return new Response(leer ? null : speicher.strom(fund.hash, von, bis), { status, headers: kopf });
}

async function entsperren({ speicher, seite, basis, request, url, ip, keks, soll }) {
  const felder = new URLSearchParams(new TextDecoder().decode(await lesen(request, 10_000)));
  const zurueck = felder.get("zurueck") ?? "";
  const bremse = `zugang:${seite.id}:${ip}`;
  const formularZiel = `${basis}/_zugang`;
  if (speicher.gebremst(bremse, 10))
    return passwortSeite(formularZiel, zurueck, "Zu viele Versuche. Bitte in 15 Minuten nochmal.", 429);
  // Vor der Prüfung zählen, sonst rutschen gleichzeitige Versuche durch.
  speicher.bremsen(bremse);
  if (!(await passwortStimmt(felder.get("passwort") ?? "", seite.passwort)))
    return passwortSeite(formularZiel, zurueck, "Das Passwort stimmt nicht.");
  speicher.bremseLoesen(bremse);
  const ziel = `${basis}/${zurueck.replace(/^[/\\]+/, "").split("/").map(encodeURIComponent).join("/")}`;
  return umleiten(ziel, 303, {
    "set-cookie": `${keks}=${soll}; Path=${basis || "/"}; HttpOnly; SameSite=Lax; Max-Age=2592000${url.protocol === "https:" ? "; Secure" : ""}`,
  });
}

// Nimmt Formulare entgegen: <form method="post" action="_formular">
async function formular({ speicher, seite, basis, request, ip }) {
  const bremse = `formular:${seite.id}:${ip}`;
  if (speicher.gebremst(bremse, 10)) throw new Fehler(429, "Zu viele Nachrichten auf einmal. Bitte später nochmal.");
  speicher.bremsen(bremse, 10);

  const daten = await lesen(request, 100_000);
  const art = request.headers.get("content-type") ?? "";
  let paare;
  try {
    if (art.includes("json")) paare = Object.entries(JSON.parse(new TextDecoder().decode(daten)));
    else paare = [...(await new Response(daten, { headers: { "content-type": art } }).formData())];
  } catch {
    throw new Fehler(400, "Das Formular konnte nicht gelesen werden.");
  }
  const felder = {};
  let weiter = "";
  let falle = false;
  for (const [name, wert] of paare.slice(0, 40)) {
    if (wert === null || typeof wert === "object") continue; // Dateianhänge werden nicht angenommen
    if (name === "_weiter") weiter = String(wert);
    else if (name === "_honig") falle = !!wert; // unsichtbares Feld, das nur Bots ausfüllen
    else {
      const k = `${name}`.slice(0, 80);
      const text = String(wert).slice(0, 5000);
      felder[k] = Object.hasOwn(felder, k) ? `${felder[k]}, ${text}` : text;
    }
  }
  if (!falle && Object.values(felder).some((w) => w.trim())) {
    if (speicher.nachrichtenZahl(seite.id) >= NACHRICHTEN_MAX) throw new Fehler(507, "Das Postfach dieser Seite ist voll.");
    speicher.nachrichtAblegen(seite.id, felder);
  }
  if ((request.headers.get("accept") ?? "").includes("application/json") || art.includes("json"))
    return Response.json({ ok: true });
  // Nur Ziele innerhalb der Seite, sonst ließe sich das Formular als Umleitung missbrauchen.
  if (/^[\w-][\w\-./]*$/.test(weiter)) return umleiten(`${basis}/${weiter}`, 303);
  return danke(`${basis}/`);
}
