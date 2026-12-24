// Die Schnittstelle hinter dem Panel. Alles außer Status und Anmelden
// verlangt einen gültigen Anmeldeschlüssel.
import { Fehler, gleich, hmac, json, lesen, nameGueltig, passwortHash, pfadPruefen, sha256, slug, zufallsname } from "./werkzeug.js";
import { online } from "./zustellung.js";

const DATEIEN_MAX = 3000;
const TAGE_30 = 30 * 24 * 3600_000;

export function passwortProblem(passwort) {
  if (!passwort) return "Es ist noch kein Passwort eingerichtet. Lege ADMIN_PASSWORT fest und starte neu.";
  if (passwort === "bitte-aendern") return "ADMIN_PASSWORT steht noch auf dem Beispielwert. Bitte ein eigenes festlegen.";
  if (passwort.length < 10) return "ADMIN_PASSWORT ist zu kurz. Nimm mindestens 10 Zeichen.";
  return null;
}

export async function api({ app, request, url, ip }) {
  const { speicher, passwort } = app;
  const weg = url.pathname.slice("/_api/".length);
  const m = request.method;
  const schluessel = `${speicher.geheimnis}:${passwort}`; // neues Passwort meldet überall ab

  if (weg === "status" && m === "GET")
    return json({ problem: passwortProblem(passwort), eigeneAdressen: !!app.seitenDomain, maxDatei: app.maxDatei });

  // Fragt der Webserver Caddy, bevor er ein Zertifikat für eine Adresse holt.
  if (weg === "tls" && m === "GET")
    return new Response(null, { status: app.kenntHost(url.searchParams.get("domain") ?? "") ? 200 : 404 });

  if (passwortProblem(passwort)) throw new Fehler(503, passwortProblem(passwort));

  if (weg === "anmelden" && m === "POST") {
    const bremse = `anmelden:${ip}`;
    if (speicher.gebremst(bremse, 10)) throw new Fehler(429, "Zu viele Versuche. Bitte in 15 Minuten nochmal.");
    speicher.bremsen(bremse);
    const { passwort: eingabe } = await koerper(request);
    if (!(await gleich(eingabe ?? "", passwort))) throw new Fehler(401, "Das Passwort stimmt nicht.");
    speicher.bremseLoesen(bremse);
    const bis = Date.now() + TAGE_30;
    return json({ schluessel: `${bis}.${await hmac(schluessel, `sitzung:${bis}`)}` });
  }

  const [bis, unterschrift] = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "").split(".");
  if (!(Number(bis) > Date.now()) || !(await gleich(unterschrift, await hmac(schluessel, `sitzung:${bis}`))))
    throw new Fehler(401, "Bitte neu anmelden.");

  // ---------- Dateien ----------
  if (weg === "inhalte" && m === "POST") {
    const daten = await lesen(request, app.maxDatei);
    const hash = await sha256(daten);
    speicher.inhaltAblegen(hash, daten);
    return json({ hash, bytes: daten.byteLength });
  }
  const inhalt = /^inhalte\/([a-f0-9]{64})$/.exec(weg);
  if (inhalt && m === "GET") {
    const i = speicher.inhalt(inhalt[1]);
    if (!i) throw new Fehler(404, "Diese Datei gibt es nicht mehr.");
    return new Response(i.bytes ? speicher.strom(i.hash, 0, i.bytes - 1) : null, {
      headers: { "content-type": "application/octet-stream", "content-length": String(i.bytes), "cache-control": "no-store" },
    });
  }

  // ---------- Seiten ----------
  if (weg === "seiten" && m === "GET")
    return json({ belegt: speicher.belegt(), seiten: speicher.seiten().map((s) => darstellen(app, url, s)) });

  if (weg === "seiten" && m === "POST") {
    const k = await koerper(request);
    const dateien = dateienPruefen(speicher, k.dateien);
    const seite = speicher.seiteAnlegen(freierName(app, k.name));
    speicher.veroeffentlichen(seite.id, dateien, notiz(k.notiz));
    return json(detail(app, url, seite.id), 201);
  }

  const treffer = /^seiten\/(\d+)(?:\/(versionen|live|nachrichten|gelesen)(?:\/(\d+))?)?$/.exec(weg);
  if (!treffer) throw new Fehler(404, "Unbekannte Adresse.");
  const [, idText, teil, unterId] = treffer;
  const id = Number(idText);
  const seite = speicher.seite(id);
  if (!seite) throw new Fehler(404, "Diese Seite gibt es nicht mehr.");

  if (!teil && m === "GET") return json(detail(app, url, id));
  if (!teil && m === "DELETE") {
    speicher.seiteLoeschen(id);
    return json({ ok: true });
  }
  if (!teil && m === "PATCH") {
    speicher.seiteAendern(id, await aenderungen(app, url, seite, await koerper(request)));
    return json(detail(app, url, id));
  }
  if (teil === "versionen" && !unterId && m === "POST") {
    const k = await koerper(request);
    // Schutz vor Überschreiben: Hat ein anderes Fenster inzwischen gespeichert?
    if (k.basis && k.basis !== seite.version)
      throw new Fehler(409, "Die Seite wurde inzwischen woanders geändert. Lade sie neu und versuch es nochmal.");
    speicher.veroeffentlichen(id, dateienPruefen(speicher, k.dateien), notiz(k.notiz));
    return json(detail(app, url, id));
  }
  if (teil === "versionen" && unterId && m === "GET") {
    if (!speicher.versionen(id).some((v) => v.id === Number(unterId))) throw new Fehler(404, "Diese Version gibt es nicht mehr.");
    return json({ dateien: speicher.dateien(Number(unterId)) });
  }
  if (teil === "live" && m === "POST") {
    const { version } = await koerper(request);
    if (!speicher.versionWaehlen(id, Number(version))) throw new Fehler(404, "Diese Version gibt es nicht mehr.");
    return json(detail(app, url, id));
  }
  if (teil === "nachrichten" && !unterId && m === "GET") return json(speicher.nachrichten(id));
  if (teil === "nachrichten" && unterId && m === "DELETE") {
    speicher.nachrichtLoeschen(id, Number(unterId));
    return json({ ok: true });
  }
  if (teil === "gelesen" && m === "POST") {
    speicher.nachrichtenGelesen(id);
    return json({ ok: true });
  }
  throw new Fehler(405, "Das geht hier nicht.");
}

async function koerper(request) {
  try {
    const k = JSON.parse(new TextDecoder().decode(await lesen(request, 2 * 1024 * 1024)));
    if (k && typeof k === "object") return k;
  } catch (e) {
    if (e instanceof Fehler) throw e;
  }
  throw new Fehler(400, "Ungültige Anfrage.");
}

const notiz = (n) => (typeof n === "string" ? n.slice(0, 200) : "");

function dateienPruefen(speicher, liste) {
  if (!Array.isArray(liste) || !liste.length) throw new Fehler(400, "Es sind keine Dateien dabei.");
  if (liste.length > DATEIEN_MAX) throw new Fehler(400, `Zu viele Dateien. Höchstens ${DATEIEN_MAX} pro Seite.`);
  const gesehen = new Set();
  return liste.map((d) => {
    const pfad = pfadPruefen(d?.pfad);
    if (gesehen.has(pfad)) throw new Fehler(400, `Die Datei ${pfad} ist doppelt.`);
    gesehen.add(pfad);
    const inhalt = speicher.inhalt(String(d.hash));
    if (!inhalt) throw new Fehler(409, `Die Datei ${pfad} ist nicht angekommen. Bitte nochmal hochladen.`);
    return { pfad, hash: inhalt.hash, bytes: inhalt.bytes };
  });
}

function freierName(app, wunsch) {
  const basis = slug(wunsch);
  if (!nameGueltig(basis)) {
    let n;
    do n = zufallsname();
    while (app.speicher.seiteNachName(n));
    return n;
  }
  let n = basis;
  for (let i = 2; app.speicher.seiteNachName(n); i++) n = `${basis}-${i}`;
  return n;
}

async function aenderungen(app, url, seite, k) {
  const { speicher } = app;
  const neu = {};
  if ("name" in k) {
    if (!nameGueltig(k.name)) throw new Fehler(400, "Der Name darf nur Kleinbuchstaben, Zahlen und Bindestriche enthalten.");
    const andere = speicher.seiteNachName(k.name);
    if (andere && andere.id !== seite.id) throw new Fehler(409, "Diesen Namen benutzt schon eine andere deiner Seiten.");
    neu.name = k.name;
  }
  if ("domain" in k) {
    const d = String(k.domain ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/:].*$/, "");
    if (d) {
      if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(d))
        throw new Fehler(400, "Das ist keine gültige Domain. Beispiel: meine-seite.de");
      // Sonst wäre das Panel nicht mehr erreichbar.
      if (d === url.hostname || d === app.seitenDomain || (app.seitenDomain && d.endsWith(`.${app.seitenDomain}`)))
        throw new Fehler(400, "Diese Adresse gehört schon zu Reinwurf selbst.");
      const andere = speicher.seiteNachDomain(d);
      if (andere && andere.id !== seite.id) throw new Fehler(409, "Diese Domain benutzt schon eine andere deiner Seiten.");
    }
    neu.domain = d || null;
  }
  if ("passwort" in k) neu.passwort = k.passwort ? await passwortHash(String(k.passwort).slice(0, 200)) : null;
  if ("pause" in k) neu.pause = k.pause ? 1 : 0;
  if ("spa" in k) neu.spa = k.spa ? 1 : 0;
  if ("ablauf" in k) {
    if (k.ablauf !== null && !Number.isSafeInteger(k.ablauf)) throw new Fehler(400, "Ungültiges Datum.");
    neu.ablauf = k.ablauf;
  }
  return neu;
}

function darstellen(app, url, s) {
  return {
    id: s.id, name: s.name, domain: s.domain, version: s.version, url: app.adresse(url, s),
    vorschau: app.grundadresse(url, s),
    geschuetzt: !!s.passwort, pause: !!s.pause, spa: !!s.spa, ablauf: s.ablauf, online: online(s),
    erstellt: s.erstellt, geaendert: s.geaendert,
    ...("woche" in s && { woche: s.woche, neu: s.neu, dateien: s.dateien, bytes: s.bytes }),
  };
}

function detail(app, url, id) {
  const { speicher } = app;
  const s = speicher.seite(id);
  const nachrichten = speicher.nachrichten(id);
  return {
    ...darstellen(app, url, s),
    dateiliste: speicher.dateien(s.version),
    versionen: speicher.versionen(id),
    statistik: speicher.statistik(id),
    nachrichten: { alle: nachrichten.length, neu: nachrichten.filter((n) => !n.gelesen).length },
  };
}
