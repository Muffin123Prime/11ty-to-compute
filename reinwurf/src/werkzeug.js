// Kleine Helfer ohne Abhängigkeiten. Nutzt nur Web-Standards, damit derselbe
// Code bei Cloudflare und unter Node läuft.

const enc = new TextEncoder();

export class Fehler extends Error {
  constructor(status, text) {
    super(text);
    this.status = status;
  }
}

export const hex = (puffer) =>
  [...new Uint8Array(puffer)].map((b) => b.toString(16).padStart(2, "0")).join("");

export const zufall = (bytes = 16) => hex(crypto.getRandomValues(new Uint8Array(bytes)));

export const sha256 = async (daten) => hex(await crypto.subtle.digest("SHA-256", daten));

export async function hmac(schluessel, text) {
  const k = await crypto.subtle.importKey(
    "raw", enc.encode(schluessel), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(text)));
}

// Vergleich über HMACs mit Zufallsschlüssel: Die Laufzeit verrät nichts.
export async function gleich(a, b) {
  const k = zufall();
  return (await hmac(k, String(a))) === (await hmac(k, String(b)));
}

async function ableiten(passwort, salz) {
  const k = await crypto.subtle.importKey("raw", enc.encode(passwort), "PBKDF2", false, ["deriveBits"]);
  // 100000 ist das Maximum, das Cloudflare zulässt.
  return hex(await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salz), iterations: 100000 }, k, 256,
  ));
}
export async function passwortHash(passwort) {
  const salz = zufall();
  return `${salz}:${await ableiten(passwort, salz)}`;
}
export async function passwortStimmt(passwort, hash) {
  const [salz, soll] = hash.split(":");
  return gleich(await ableiten(passwort, salz), soll);
}

// Liest einen Body und bricht ab, sobald er zu groß wird.
export async function lesen(request, max) {
  if (Number(request.headers.get("content-length")) > max) throw zuGross(max);
  if (!request.body) return new Uint8Array(0);
  const teile = [];
  let summe = 0;
  const leser = request.body.getReader();
  for (;;) {
    const { done, value } = await leser.read();
    if (done) break;
    summe += value.byteLength;
    if (summe > max) {
      await leser.cancel().catch(() => {});
      throw zuGross(max);
    }
    teile.push(value);
  }
  if (teile.length === 1) return teile[0];
  const alles = new Uint8Array(summe);
  let pos = 0;
  for (const t of teile) {
    alles.set(t, pos);
    pos += t.byteLength;
  }
  return alles;
}
const zuGross = (max) =>
  new Fehler(413, `Zu groß. Erlaubt sind höchstens ${Math.floor(max / 1024 / 1024) || 1} MB pro Datei.`);

const NAME = /^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/;
const BELEGT = new Set(["www", "api", "admin", "panel", "mail", "ftp"]);
export const nameGueltig = (n) => typeof n === "string" && NAME.test(n) && !BELEGT.has(n);

export function slug(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-+|-+$/g, "");
}

const WIE = ["flinker", "heller", "bunter", "leiser", "kluger", "warmer", "frischer", "wilder", "sanfter", "mutiger"];
const WAS = ["fuchs", "stern", "hafen", "wald", "komet", "igel", "leuchtturm", "falke", "garten", "bach"];
export function zufallsname() {
  const [a, b, c] = crypto.getRandomValues(new Uint32Array(3));
  return `${WIE[a % WIE.length]}-${WAS[b % WAS.length]}-${100 + (c % 900)}`;
}

// Macht aus einem Dateipfad eine sichere, einheitliche Form.
export function pfadPruefen(pfad) {
  const p = String(pfad).normalize("NFC").replace(/\\/g, "/").replace(/^\/+/, "");
  const teile = p.split("/");
  if (!p || p.length > 400 || /[\u0000-\u001f]/.test(p) || teile.some((t) => !t || t === "." || t === ".."))
    throw new Fehler(400, `Ungültiger Dateiname: ${String(pfad).slice(0, 80)}`);
  return p;
}

const TYPEN = {
  html: "text/html", htm: "text/html", css: "text/css", js: "text/javascript", mjs: "text/javascript",
  json: "application/json", map: "application/json", webmanifest: "application/manifest+json",
  txt: "text/plain", md: "text/plain", csv: "text/csv", xml: "application/xml",
  svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
  webp: "image/webp", avif: "image/avif", ico: "image/x-icon", bmp: "image/bmp",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/mp4",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf",
  pdf: "application/pdf", wasm: "application/wasm", zip: "application/zip",
  glb: "model/gltf-binary", gltf: "model/gltf+json",
};
export const endung = (pfad) => (/\.([a-z0-9]+)$/i.exec(pfad)?.[1] ?? "").toLowerCase();
export function typ(pfad) {
  const t = TYPEN[endung(pfad)] ?? "application/octet-stream";
  return /^text\/|json|javascript|xml/.test(t) ? `${t}; charset=utf-8` : t;
}

export const sicher = (t) =>
  String(t).replace(/[&<>"']/g, (z) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[z]);

const tagFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });
export const tag = (ms) => tagFormat.format(ms);

export const json = (daten, status = 200) =>
  new Response(JSON.stringify(daten), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
