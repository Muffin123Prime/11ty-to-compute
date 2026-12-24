// Die Schnittstelle hinter dem Panel. Alles außer Status und Anmelden
// verlangt einen gültigen Anmeldeschlüssel.
import { Fehler, gleich, hmac, json, lesen, nameGueltig, passwortHash, passwortStimmt, pfadPruefen, sha256, slug, zufall, zufallsname } from "./werkzeug.js";
import { kennung } from "./speicher.js";
import { online } from "./zustellung.js";

const DATEIEN_MAX = 3000;
const TAG = 24 * 3600_000;
const NUTZER_MAX = 300;
const SEITEN_MAX = 200; // pro Person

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

  if (weg === "status" && m === "GET") {
    const problem = passwortProblem(passwort);
    if (!problem) await adminEinrichten(app);
    return json({ problem, getrennt: app.getrennt, maxDatei: app.maxDatei, offen: istOffen(speicher), adminLink: !!speicher.einstellung("adminlink") });
  }

  // Fragt der Webserver Caddy, bevor er ein Zertifikat für eine Adresse holt.
  if (weg === "tls" && m === "GET")
    return new Response(null, { status: app.kenntHost(url.searchParams.get("domain") ?? "") ? 200 : 404 });

  if (passwortProblem(passwort)) throw new Fehler(503, passwortProblem(passwort));

  await adminEinrichten(app);

  if (weg === "anmelden" && m === "POST") {
    const k = await koerper(request);
    const name = String(k.name ?? "").trim().slice(0, 60);
    const bremsen = [[`anmelden:${ip}`, 10], [`konto:${kennung(name)}`, 60]];
    if (bremsen.some(([b, max]) => speicher.gebremst(b, max))) throw new Fehler(429, "Zu viele Versuche. Bitte in 15 Minuten nochmal.");
    for (const [b] of bremsen) speicher.bremsen(b);
    const n = speicher.nutzerNachName(name);
    if (!(await kontoPasswortStimmt(app, n, k.passwort))) throw new Fehler(401, "Name oder Passwort stimmt nicht.");
    if (n.gesperrt) throw new Fehler(403, "Dein Konto ist gesperrt. Frag den Admin.");
    for (const [b] of bremsen) speicher.bremseLoesen(b);
    return json({ schluessel: await sitzung(app, n) });
  }

  // Geheimer Link: Wer ihn öffnet, ist ohne Passwort als Admin angemeldet.
  if (weg === "adminlink" && m === "POST") {
    const bremse = `adminlink:${ip}`;
    if (speicher.gebremst(bremse, 10)) throw new Fehler(429, "Zu viele Versuche. Bitte in 15 Minuten nochmal.");
    speicher.bremsen(bremse);
    const { code } = await koerper(request);
    const soll = speicher.einstellung("adminlink");
    if (!soll || !(await gleich(await hmac(speicher.geheimnis, `adminlink:${code}`), soll)))
      throw new Fehler(403, "Dieser Admin-Link gilt nicht mehr.");
    speicher.bremseLoesen(bremse);
    return json({ schluessel: await sitzung(app, speicher.nutzer(1)) });
  }

  // Ist die Registrierung offen, darf jeder ein Konto anlegen, sonst nur mit Einladungslink.
  if (weg === "registrieren" && m === "POST") {
    const bremse = `registrieren:${ip}`;
    if (speicher.gebremst(bremse, 30)) throw new Fehler(429, "Zu viele Versuche. Bitte in einer Stunde nochmal.");
    speicher.bremsen(bremse, 60);
    const k = await koerper(request);
    const code = speicher.einstellung("einladung");
    if (!istOffen(speicher) && (!code || !(await gleich(k.code, code)))) throw new Fehler(403, "Ein neues Konto geht gerade nur mit gültigem Einladungslink. Frag den Admin.");
    if (k.nurPruefen) return json({ ok: true });
    if (speicher.nutzerZahl() >= NUTZER_MAX) throw new Fehler(403, "Es sind schon zu viele Leute angemeldet.");
    const name = nutzernamePruefen(speicher, k.name);
    const hash = await passwortHash(neuesPasswort(k.passwort));
    if (speicher.nutzerNachName(name)) throw new Fehler(409, "Diesen Namen gibt es schon."); // während des Rechnens vergeben
    const n = speicher.nutzerAnlegen(name, hash);
    speicher.notieren(n, "neu");
    return json({ schluessel: await sitzung(app, n) }, 201);
  }

  // Link zum Zurücksetzen, den der Admin erzeugt hat.
  if (weg === "zuruecksetzen" && m === "POST") {
    const bremse = `zuruecksetzen:${ip}`;
    if (speicher.gebremst(bremse, 10)) throw new Fehler(429, "Zu viele Versuche. Bitte in 15 Minuten nochmal.");
    speicher.bremsen(bremse);
    const k = await koerper(request);
    const [id, code] = String(k.code ?? "").split("-");
    const n = speicher.nutzer(Number(id) || 0);
    const [soll, bis] = (n?.zuruecksetzen ?? "").split(":");
    if (!soll || Number(bis) < Date.now() || !(await gleich(await hmac(speicher.geheimnis, code ?? ""), soll)))
      throw new Fehler(403, "Dieser Link gilt nicht mehr. Frag den Admin nach einem neuen.");
    const hash = await passwortHash(neuesPasswort(k.passwort));
    speicher.nutzerAendern(n.id, { passwort: hash, zuruecksetzen: null });
    return json({ schluessel: await sitzung(app, speicher.nutzer(n.id)) });
  }

  // ---------- Ab hier nur angemeldet ----------
  const ich = await wer(app, request);
  if (!ich) throw new Fehler(401, "Bitte neu anmelden.");
  if (!ich.aktiv || Date.now() - ich.aktiv > 10 * 60_000) speicher.nutzerAendern(ich.id, { aktiv: Date.now() });

  if (weg === "ich" && m === "GET")
    return json({
      id: ich.id, name: ich.name, admin: !!ich.admin, startpasswort: ich.passwort === null,
      belegt: speicher.belegtVon(ich.id), limit: ich.limit_mb * 1e6,
    });
  if (weg === "ich" && m === "PATCH") {
    const k = await koerper(request);
    // Das Startpasswort hat die Person gerade erst eingegeben, das eigene fragen wir nochmal ab.
    if (ich.passwort !== null) {
      const bremse = `aendern:${ich.id}`;
      if (speicher.gebremst(bremse, 10)) throw new Fehler(429, "Zu viele Versuche. Bitte in 15 Minuten nochmal.");
      speicher.bremsen(bremse);
      if (!(await kontoPasswortStimmt(app, ich, k.altes))) throw new Fehler(400, "Das alte Passwort stimmt nicht.");
      speicher.bremseLoesen(bremse);
    }
    const hash = await passwortHash(neuesPasswort(k.passwort));
    if (k.name && kennung(String(k.name)) !== ich.kennung) {
      const name = nutzernamePruefen(speicher, k.name);
      speicher.nutzerAendern(ich.id, { name, kennung: kennung(name) });
    }
    speicher.nutzerAendern(ich.id, { passwort: hash });
    return json({ schluessel: await sitzung(app, speicher.nutzer(ich.id)) });
  }
  if (weg === "ich" && m === "DELETE") {
    if (ich.admin) throw new Fehler(400, "Ein Admin-Konto lässt sich hier nicht löschen.");
    speicher.notieren(ich, "weg");
    speicher.nutzerLoeschen(ich.id);
    return json({ ok: true });
  }

  if (weg.startsWith("admin/")) {
    if (!ich.admin) throw new Fehler(403, "Das darf nur der Admin.");
    return admin({ app, request, weg: weg.slice(6), m, ich });
  }

  // ---------- Dateien ----------
  if (weg === "inhalte" && m === "POST") {
    // Bremst, wer Dateien hochlädt, ohne sie je zu veröffentlichen.
    const bremse = `hochladen:${ich.id}`;
    if (speicher.gebremst(bremse, ich.limit_mb * 3e6)) throw new Fehler(429, "Du hast sehr viel auf einmal hochgeladen. Bitte in einer Stunde weiter.");
    const daten = await lesen(request, app.maxDatei);
    speicher.bremsen(bremse, 60, daten.byteLength);
    const hash = await sha256(daten);
    speicher.inhaltAblegen(hash, daten);
    return json({ hash, bytes: daten.byteLength });
  }
  // Wer den vollen Fingerabdruck kennt, kennt die Datei schon. Er wird nirgends öffentlich gezeigt.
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
    return json(speicher.seiten(ich.admin && url.searchParams.has("alle") ? null : ich.id).map((s) => darstellen(app, url, s)));

  if (weg === "seiten" && m === "POST") {
    const k = await koerper(request);
    const dateien = dateienPruefen(speicher, k.dateien);
    platzPruefen(speicher, ich, dateien);
    if (speicher.seiten(ich.id).length >= SEITEN_MAX) throw new Fehler(400, `Mehr als ${SEITEN_MAX} Seiten gehen nicht.`);
    const seite = speicher.seiteAnlegen(ich.id, freierName(app, k.name));
    speicher.veroeffentlichen(seite.id, dateien, notiz(k.notiz));
    speicher.notieren(ich, "seite", seite.name, seite.id);
    return json(detail(app, url, seite.id), 201);
  }

  const treffer = /^seiten\/(\d+)(?:\/(versionen|live|nachrichten|gelesen)(?:\/(\d+))?)?$/.exec(weg);
  if (!treffer) throw new Fehler(404, "Unbekannte Adresse.");
  const [, idText, teil, unterId] = treffer;
  const id = Number(idText);
  const seite = speicher.seite(id);
  // Fremde Seiten sehen für normale Nutzer aus, als gäbe es sie nicht.
  if (!seite || (seite.nutzer !== ich.id && !ich.admin)) throw new Fehler(404, "Diese Seite gibt es nicht mehr.");

  if (!teil && m === "GET") return json(detail(app, url, id));
  if (!teil && m === "DELETE") {
    speicher.seiteLoeschen(id);
    speicher.notieren(ich, "geloescht", seite.name);
    return json({ ok: true });
  }
  if (!teil && m === "PATCH") {
    const neu = await aenderungen(app, url, seite, await koerper(request), ich);
    speicher.seiteAendern(id, neu);
    if (neu.name && neu.name !== seite.name) speicher.notieren(ich, "umbenannt", `${seite.name} → ${neu.name}`, id);
    if ("sperre" in neu) speicher.notieren(ich, neu.sperre ? "seite-gesperrt" : "seite-frei", seite.name, id);
    return json(detail(app, url, id));
  }
  if (teil === "versionen" && !unterId && m === "POST") {
    const k = await koerper(request);
    // Schutz vor Überschreiben: Hat ein anderes Fenster inzwischen gespeichert?
    if (k.basis && k.basis !== seite.version)
      throw new Fehler(409, "Die Seite wurde inzwischen woanders geändert. Lade sie neu und versuch es nochmal.");
    const dateien = dateienPruefen(speicher, k.dateien);
    platzPruefen(speicher, speicher.nutzer(seite.nutzer), dateien);
    speicher.veroeffentlichen(id, dateien, notiz(k.notiz));
    speicher.notieren(ich, "version", seite.name, id);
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

async function aenderungen(app, url, seite, k, ich) {
  const { speicher } = app;
  const neu = {};
  if ("name" in k) {
    if (!nameGueltig(k.name)) throw new Fehler(400, "Der Name darf nur Kleinbuchstaben, Zahlen und Bindestriche enthalten.");
    const andere = speicher.seiteNachName(k.name);
    if (andere && andere.id !== seite.id) throw new Fehler(409, "Diesen Namen gibt es schon. Nimm einen anderen.");
    neu.name = k.name;
  }
  if ("sperre" in k) {
    if (!ich.admin) throw new Fehler(403, "Das darf nur der Admin.");
    neu.sperre = k.sperre ? 1 : 0;
  }
  if ("domain" in k) {
    if (!ich.admin) throw new Fehler(403, "Eigene Domains richtet der Admin ein.");
    const d = String(k.domain ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/:].*$/, "");
    if (d) {
      if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(d))
        throw new Fehler(400, "Das ist keine gültige Domain. Beispiel: meine-seite.de");
      // Sonst wäre das Panel nicht mehr erreichbar.
      if (d === url.hostname || (app.seitenWorker && d === app.seitenHost(url.hostname)) || d === app.seitenDomain || (app.seitenDomain && d.endsWith(`.${app.seitenDomain}`)))
        throw new Fehler(400, "Diese Adresse gehört schon zu Reinwurf selbst.");
      const andere = speicher.seiteNachDomain(d);
      if (andere && andere.id !== seite.id) throw new Fehler(409, "Diese Domain benutzt schon eine andere Seite.");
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
    besitzer: { id: s.nutzer, name: s.besitzer, gesperrt: !!s.besitzer_gesperrt }, sperre: !!(s.sperre || s.besitzer_gesperrt),
    geschuetzt: !!s.passwort, pause: !!s.pause, spa: !!s.spa, ablauf: s.ablauf, online: online(s),
    erstellt: s.erstellt, geaendert: s.geaendert,
    ...("woche" in s && { woche: s.woche, aufrufe: s.aufrufe, anfragen: s.anfragen, neu: s.neu, dateien: s.dateien, bytes: s.bytes }),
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

// ---------- Konten ----------
// Konto 1 ist der Admin. Sein Startpasswort kommt aus ADMIN_PASSWORT, danach legt er
// ein eigenes fest. Ändert jemand ADMIN_PASSWORT, gilt wieder dieses: der Notausgang,
// falls der Admin sein Passwort vergisst.
const istOffen = (speicher) => speicher.einstellung("registrierung") !== "zu";
async function adminEinrichten(app) {
  if (app.adminBereit) return;
  const { speicher, passwort } = app;
  const marke = await hmac(speicher.geheimnis, `start:${passwort}`);
  if (!speicher.nutzer(1)) speicher.nutzerAnlegen("admin", null, 1);
  else if (speicher.einstellung("startpasswort") !== marke) speicher.nutzerAendern(1, { passwort: null, gesperrt: 0, admin: 1 });
  speicher.einstellung("startpasswort", marke);
  // Ebenso ADMIN_LINK: Ein neuer Wert ersetzt den Link, auch einen im Panel erzeugten.
  if (app.adminLink?.length >= 32) {
    const m = await hmac(speicher.geheimnis, `adminlink:${app.adminLink}`);
    if (speicher.einstellung("adminlink-start") !== m) speicher.einstellung("adminlink", m);
    speicher.einstellung("adminlink-start", m);
  }
  app.adminBereit = true;
}

// Auch bei unbekanntem Namen wird gerechnet, damit die Dauer nicht verrät, wen es gibt.
const ATTRAPPE = `${"0".repeat(32)}:${"0".repeat(64)}`;
async function kontoPasswortStimmt(app, n, eingabe) {
  const e = String(eingabe ?? "").slice(0, 200);
  const stimmt = await passwortStimmt(e, n?.passwort ?? ATTRAPPE);
  if (n?.id === 1 && n.passwort === null) return gleich(e, app.passwort);
  return !!n && stimmt;
}

// Ein neues Passwort meldet überall ab, beim Admin auch ein neuer Admin-Link.
const unterschreiben = (app, n, bis) =>
  hmac(app.speicher.geheimnis, `sitzung:${n.id}:${bis}:${n.passwort ?? app.passwort}${n.id === 1 ? `:${app.speicher.einstellung("adminlink")}` : ""}`);
async function sitzung(app, n) {
  const bis = Date.now() + 30 * TAG;
  return `${n.id}.${bis}.${await unterschreiben(app, n, bis)}`;
}
async function wer(app, request) {
  const [id, bis, unterschrift] = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "").split(".");
  const n = Number(id) ? app.speicher.nutzer(Number(id)) : null;
  if (!n || n.gesperrt || !(Number(bis) > Date.now())) return null;
  return (await gleich(unterschrift, await unterschreiben(app, n, bis))) ? n : null;
}

function neuesPasswort(p) {
  if (typeof p !== "string" || p.length < 8) throw new Fehler(400, "Das Passwort braucht mindestens 8 Zeichen.");
  if (p.length > 200) throw new Fehler(400, "Das Passwort ist zu lang.");
  return p;
}
function nutzernamePruefen(speicher, roh) {
  const name = String(roh ?? "").trim().normalize("NFC");
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,29}$/u.test(name))
    throw new Fehler(400, "Der Name braucht 2 bis 30 Zeichen. Erlaubt sind Buchstaben, Zahlen, Leerzeichen, Punkt und Strich.");
  if (speicher.nutzerNachName(name)) throw new Fehler(409, "Diesen Namen gibt es schon.");
  return name;
}

function platzPruefen(speicher, n, dateien) {
  if (speicher.belegtVon(n.id, dateien) > n.limit_mb * 1e6)
    throw new Fehler(507, `Dein Speicher ist voll (${n.limit_mb} MB). Lösch eine alte Seite oder frag den Admin nach mehr Platz.`);
}

// ---------- Nur für den Admin ----------
async function admin({ app, request, weg, m, ich }) {
  const { speicher } = app;
  if (weg === "uebersicht" && m === "GET")
    return json({
      nutzer: speicher.nutzerListe().map((n) => ({ ...n, admin: !!n.admin, gesperrt: !!n.gesperrt, limit: n.limit_mb * 1e6 })),
      aktivitaet: speicher.aktivitaet(),
      statistik: speicher.statistik(null),
      anfragen: speicher.anfragenStatistik(),
      offen: istOffen(speicher),
      belegt: speicher.belegt(),
      einladung: speicher.einstellung("einladung"),
      getrennt: app.getrennt,
    });

  if (weg === "nachrichten" && m === "GET") return json(speicher.alleNachrichten());
  if (weg === "registrierung" && m === "POST") {
    speicher.einstellung("registrierung", (await koerper(request)).offen ? null : "zu");
    return json({ ok: true });
  }
  if (weg === "adminlink" && m === "POST") {
    if (ich.id !== 1) throw new Fehler(403, "Das darf nur der Haupt-Admin.");
    const code = zufall(32);
    speicher.einstellung("adminlink", await hmac(speicher.geheimnis, `adminlink:${code}`));
    return json({ code, schluessel: await sitzung(app, ich) });
  }
  if (weg === "einladung" && m === "POST") {
    const code = zufall(12);
    speicher.einstellung("einladung", code);
    return json({ einladung: code });
  }
  if (weg === "einladung" && m === "DELETE") {
    speicher.einstellung("einladung", null);
    return json({ ok: true });
  }

  const [, idText, teil] = /^nutzer\/(\d+)(\/link)?$/.exec(weg) ?? [];
  const n = idText && speicher.nutzer(Number(idText));
  if (!n) throw new Fehler(404, "Dieses Konto gibt es nicht mehr.");
  if (teil && m === "POST") {
    const code = zufall(16);
    speicher.nutzerAendern(n.id, { zuruecksetzen: `${await hmac(speicher.geheimnis, code)}:${Date.now() + TAG}` });
    return json({ code: `${n.id}-${code}` });
  }
  // Konto 1 und das eigene bleiben unantastbar, sonst sperrt sich der Admin selbst aus.
  if ((n.id === 1 || n.id === ich.id) && m !== "GET") throw new Fehler(400, "Dieses Konto lässt sich hier nicht ändern.");
  if (!teil && m === "PATCH") {
    const k = await koerper(request);
    if ("gesperrt" in k) {
      speicher.nutzerAendern(n.id, { gesperrt: k.gesperrt ? 1 : 0 });
      speicher.notieren(ich, k.gesperrt ? "gesperrt" : "entsperrt", n.name);
    }
    if ("admin" in k) speicher.nutzerAendern(n.id, { admin: k.admin ? 1 : 0 });
    if ("limit" in k) {
      if (!Number.isInteger(k.limit) || k.limit < 1 || k.limit > 100_000) throw new Fehler(400, "Bitte eine Zahl in MB angeben.");
      speicher.nutzerAendern(n.id, { limit_mb: k.limit });
    }
    return json({ ok: true });
  }
  if (!teil && m === "DELETE") {
    speicher.notieren(ich, "konto-geloescht", n.name);
    speicher.nutzerLoeschen(n.id);
    return json({ ok: true });
  }
  throw new Fehler(405, "Das geht hier nicht.");
}
