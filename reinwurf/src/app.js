// Herzstück: nimmt jede Anfrage an und entscheidet, wohin sie gehört.
//
// Drei Betriebsarten:
//   SEITEN_DOMAIN   Panel auf example.de, Seiten auf name.example.de
//   SEITEN_WORKER   Panel auf reinwurf.konto.workers.dev, Seiten auf seiten.konto.workers.dev/name/
//   nichts davon    Panel auf /, Seiten auf /name/. Nur zum Ausprobieren: Panel und
//                   fremde Seiten teilen sich dann eine Adresse, das ist mit mehreren
//                   Leuten nicht sicher.
import { Speicher } from "./speicher.js";
import { Fehler, json, nameGueltig } from "./werkzeug.js";
import { api } from "./api.js";
import { zustellen } from "./zustellung.js";
import { nichtGefunden, systemseite } from "./systemseiten.js";

const PANEL_KOPF = {
  "content-security-policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src *; " +
    "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "cross-origin-opener-policy": "same-origin",
  "referrer-policy": "no-referrer",
};

export class App {
  /**
   * @param db        Datenbank-Adapter, siehe speicher.js
   * @param dateien   (request) => Response für die Dateien des Panels
   */
  constructor({ db, dateien, passwort, adminLink, seitenDomain, seitenWorker, maxDatei }) {
    this.speicher = new Speicher(db);
    this.dateien = dateien;
    this.passwort = passwort;
    this.adminLink = adminLink || null;
    this.seitenDomain = seitenDomain?.trim().toLowerCase() || null;
    this.seitenWorker = seitenWorker || null;
    this.maxDatei = maxDatei;
  }

  // Die Adresse, die immer funktioniert, auch wenn eine eigene Domain noch
  // nicht fertig eingerichtet ist.
  grundadresse(url, seite) {
    if (this.seitenWorker) return `${url.protocol}//${this.seitenHost(url.host)}/${seite.name}/`;
    if (this.seitenDomain) return `${url.protocol}//${seite.name}.${this.seitenDomain}${url.port ? `:${url.port}` : ""}/`;
    return `${url.origin}/${seite.name}/`;
  }

  adresse(url, seite) {
    return seite.domain ? `https://${seite.domain}/` : this.grundadresse(url, seite);
  }

  // reinwurf.konto.workers.dev -> seiten.konto.workers.dev
  seitenHost(host) {
    return `${this.seitenWorker}.${host.split(".").slice(1).join(".")}`;
  }
  get getrennt() {
    return !!(this.seitenDomain || this.seitenWorker);
  }

  unterdomain(host) {
    return this.seitenDomain && host.endsWith(`.${this.seitenDomain}`) ? host.slice(0, -this.seitenDomain.length - 1) : null;
  }
  kenntHost(host) {
    host = host.toLowerCase();
    if (host === this.seitenDomain || this.speicher.seiteNachDomain(host)) return true;
    const name = this.unterdomain(host);
    return !!name && nameGueltig(name) && !!this.speicher.seiteNachName(name);
  }

  async bearbeiten(request, ip = "unbekannt") {
    const url = new URL(request.url);
    try {
      return await this.verteilen(request, url, ip);
    } catch (e) {
      const voll = /SQLITE_FULL|database or disk is full/.test(e?.message);
      if (!(e instanceof Fehler) && !voll) console.error(e);
      const status = voll ? 507 : (e.status ?? 500);
      const text = voll
        ? "Der Speicher ist voll. Lösche alte Seiten, dann geht es weiter."
        : e instanceof Fehler ? e.message : "Da ist etwas schiefgegangen. Bitte nochmal versuchen.";
      return url.pathname.startsWith("/_api/")
        ? json({ fehler: text }, status)
        : systemseite("Fehler", `<h1>Das hat nicht geklappt</h1><p>${text}</p>`, status);
    }
  }

  async verteilen(request, url, ip) {
    const { speicher } = this;
    const host = url.hostname.toLowerCase();
    let weg;
    try {
      weg = decodeURIComponent(url.pathname).normalize("NFC");
    } catch {
      return nichtGefunden();
    }
    const ausliefern = (seite, basis, pfad) => {
      if (!url.searchParams.has("_vorschau")) speicher.anfrage(seite.id);
      return zustellen({ speicher, seite, basis, pfad, request, url, ip });
    };

    // 1. Eigene Adresse einer Seite
    const unter = this.unterdomain(host);
    if (unter === "www") return Response.redirect(`${url.protocol}//${this.seitenDomain}${url.port ? `:${url.port}` : ""}/`, 302);
    const direkt = unter ? speicher.seiteNachName(unter) : speicher.seiteNachDomain(host);
    if (direkt) return ausliefern(direkt, "", weg.slice(1));
    if (unter) return nichtGefunden();

    // 2. Panel. Auf der Adresse der Seiten gibt es davon nichts.
    const seitenHost = !!this.seitenWorker && host.split(".")[0] === this.seitenWorker;
    if (seitenHost && (weg === "/" || weg.startsWith("/_") || weg === "/robots.txt" || weg === "/favicon.ico")) return nichtGefunden();
    if (weg.startsWith("/_api/")) return api({ app: this, request, url, ip });
    if (weg === "/robots.txt") return new Response("User-agent: *\nDisallow: /_api/\nDisallow: /_panel/\n");
    if (weg === "/" || weg.startsWith("/_panel/") || weg === "/favicon.ico") {
      if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
      const ziel = new URL(weg === "/favicon.ico" ? "/_panel/symbol.svg" : weg, url);
      const antwort = await this.dateien(new Request(ziel, { method: request.method, headers: request.headers }));
      const kopf = new Headers(antwort.headers);
      for (const [k, v] of Object.entries(PANEL_KOPF)) kopf.set(k, v);
      return new Response(antwort.body, { status: antwort.status, headers: kopf });
    }

    // 3. Seite unter /name/
    const [, name, rest] = /^\/([^/]+)(\/.*)?$/s.exec(weg) ?? [];
    const seite = name && nameGueltig(name) && speicher.seiteNachName(name);
    if (seite) {
      if (this.seitenDomain || (this.seitenWorker && !seitenHost)) {
        const pfad = url.pathname.slice(name.length + 2);
        return Response.redirect(this.grundadresse(url, seite) + pfad + url.search, 302);
      }
      if (rest === undefined) return new Response(null, { status: 302, headers: { location: `/${name}/${url.search}` } });
      return ausliefern(seite, `/${name}`, rest.slice(1));
    }

    // 4. Eine Seite hat "/bild.png" statt "bild.png" geladen: Der Referer
    //    verrät, zu welcher Seite das gehört.
    const vonSeite = !this.seitenDomain && this.seiteAusReferer(request, url);
    if (vonSeite)
      return new Response(null, {
        status: 307,
        headers: { location: `/${vonSeite.name}${url.pathname}${url.search}`, "cache-control": "no-store", vary: "referer" },
      });
    return nichtGefunden();
  }

  seiteAusReferer(request, url) {
    try {
      const r = new URL(request.headers.get("referer"));
      const name = r.origin === url.origin && r.pathname.split("/")[1];
      return name && nameGueltig(name) ? this.speicher.seiteNachName(name) : null;
    } catch {
      return null;
    }
  }
}
