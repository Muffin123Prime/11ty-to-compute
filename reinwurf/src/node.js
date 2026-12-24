// Betrieb auf eigenem Rechner oder Server: node src/node.js
import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { App } from "./app.js";
import { typ } from "./werkzeug.js";

const PUBLIC = fileURLToPath(new URL("../public", import.meta.url));

export function datenbank(datei) {
  const db = new DatabaseSync(datei);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000");
  const vorbereitet = new Map();
  return {
    alle(sql, ...werte) {
      let s = vorbereitet.get(sql);
      if (!s) vorbereitet.set(sql, (s = db.prepare(sql)));
      return s.all(...werte);
    },
    zusammen(fn) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const r = fn();
        db.exec("COMMIT");
        return r;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    schliessen: () => db.close(),
  };
}

// Die Panel-Dateien werden einmal beim Start gelesen. Was nicht in dieser
// Liste steht, kann auch niemand abrufen.
export function panelDateien() {
  const liste = new Map();
  for (const e of readdirSync(PUBLIC, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const voll = join(e.parentPath, e.name);
    const inhalt = readFileSync(voll);
    const pfad = voll.slice(PUBLIC.length).replaceAll("\\", "/");
    const etag = `"${createHash("sha256").update(inhalt).digest("hex").slice(0, 24)}"`;
    liste.set(pfad === "/index.html" ? "/" : pfad, { inhalt, etag, pfad });
  }
  return (request) => {
    const d = liste.get(new URL(request.url).pathname);
    if (!d) return new Response("Nicht gefunden", { status: 404 });
    const headers = { "content-type": typ(d.pfad), etag: d.etag, "cache-control": "no-cache" };
    if (request.headers.get("if-none-match") === d.etag) return new Response(null, { status: 304, headers });
    return new Response(request.method === "HEAD" ? null : d.inhalt, { headers });
  };
}

export function starten({ app, port, proxy = false }) {
  const server = createServer(async (req, res) => {
    try {
      const h = req.headers;
      // Weitergereichte Angaben nur glauben, wenn wirklich ein eigener Webserver davorsteht.
      const proto = proxy && h["x-forwarded-proto"] === "https" ? "https" : "http";
      const ip = (proxy && h["x-forwarded-for"]?.split(",").at(-1).trim()) || req.socket.remoteAddress;
      let request;
      try {
        const url = new URL(`${proto}://${h.host}`);
        const [pfad, ...suche] = req.url.split("?");
        url.pathname = pfad;
        url.search = suche.join("?");
        const headers = new Headers();
        for (const [k, v] of Object.entries(h)) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
        const mitBody = req.method !== "GET" && req.method !== "HEAD";
        request = new Request(url, { method: req.method, headers, ...(mitBody && { body: Readable.toWeb(req), duplex: "half" }) });
      } catch {
        res.writeHead(400).end();
        return;
      }
      const antwort = await app.bearbeiten(request, ip);
      res.writeHead(antwort.status, Object.fromEntries(antwort.headers));
      if (antwort.body) await pipeline(Readable.fromWeb(antwort.body), res);
      else res.end();
    } catch (e) {
      // Besucher hat die Verbindung geschlossen: kein Fehler.
      if (e?.code !== "ERR_STREAM_PREMATURE_CLOSE" && e?.code !== "ECONNRESET") console.error(e);
      res.destroy();
    }
  });
  server.requestTimeout = 30 * 60_000; // langsame Leitungen dürfen große Dateien hochladen
  return new Promise((ok, fehler) => server.once("error", fehler).listen(port, () => ok(server)));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const daten = process.env.DATEN || "daten";
  mkdirSync(daten, { recursive: true });
  let passwort = process.env.ADMIN_PASSWORT;
  if (!passwort) {
    const datei = join(daten, "passwort.txt");
    if (!existsSync(datei)) writeFileSync(datei, `${randomBytes(9).toString("base64url")}\n`, { mode: 0o600 });
    passwort = readFileSync(datei, "utf8").trim();
    console.log(`Anmelden mit Name „admin“ und Passwort: ${passwort}   (steht auch in ${datei})`);
  }
  const db = datenbank(join(daten, "reinwurf.db"));
  const app = new App({
    db, passwort,
    adminLink: process.env.ADMIN_LINK,
    dateien: panelDateien(),
    seitenDomain: process.env.SEITEN_DOMAIN,
    seitenWorker: process.env.SEITEN_WORKER,
    maxDatei: (Number(process.env.MAX_MB) || 200) * 1024 * 1024,
  });
  const port = Number(process.env.PORT) || 3000;
  const server = await starten({ app, port, proxy: process.env.HINTER_PROXY === "ja" });
  console.log(`Reinwurf läuft: http://localhost:${port}`);
  const ende = () => {
    server.close(() => {
      db.schliessen();
      process.exit(0);
    });
    server.closeAllConnections();
  };
  process.on("SIGTERM", ende);
  process.on("SIGINT", ende);
}
