import { test } from "node:test";
import assert from "node:assert/strict";
import { App } from "../src/app.js";
import { datenbank, panelDateien, starten } from "../src/node.js";

const PW = "sehr-geheim-123";
const neueApp = (extra = {}) =>
  new App({ db: datenbank(":memory:"), dateien: panelDateien(), passwort: PW, maxDatei: 5 * 1024 * 1024, ...extra });

function werkbank(app, ort = "http://host.test") {
  let schluessel = "";
  const holen = (weg, o = {}) =>
    app.bearbeiten(new Request(weg.startsWith("http") ? weg : ort + weg, { ...o, headers: { "user-agent": "Mozilla/5.0", ...o.headers } }), o.ip ?? "1.1.1.1");
  const api = async (weg, method = "GET", daten) => {
    const r = await holen(`/_api/${weg}`, { method, headers: { authorization: `Bearer ${schluessel}` }, body: daten && JSON.stringify(daten) });
    return { status: r.status, daten: await r.json() };
  };
  const inhalt = async (d) =>
    (await (await holen("/_api/inhalte", { method: "POST", headers: { authorization: `Bearer ${schluessel}` }, body: d })).json()).hash;
  const packen = (o) => Promise.all(Object.entries(o).map(async ([pfad, d]) => ({ pfad, hash: await inhalt(d) })));
  return {
    setzen: (s) => (schluessel = s), holen, api, inhalt, packen,
    async anmelden() {
      schluessel = (await api("anmelden", "POST", { name: "Admin", passwort: PW })).daten.schluessel;
      assert.ok(schluessel);
    },
    seite: async (name, o) => (await api("seiten", "POST", { name, dateien: await packen(o) })).daten,
  };
}
const fertig = async (extra, ort) => {
  const app = neueApp(extra);
  const w = werkbank(app, ort);
  await w.anmelden();
  return { app, ...w };
};

test("Datei rein, Website da, ohne Zusätze im HTML", async () => {
  const w = await fertig();
  const s = await w.seite("Mein Café!", { "index.html": "<h1>Hallo</h1>" });
  assert.equal(s.name, "mein-cafe");
  assert.equal(s.url, "http://host.test/mein-cafe/");
  const r = await w.holen("/mein-cafe/");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /text\/html/);
  assert.equal(await r.text(), "<h1>Hallo</h1>");
  assert.equal((await w.holen("/mein-cafe")).headers.get("location"), "/mein-cafe/");
  assert.equal((await w.seite("Mein Café", { "index.html": "x" })).name, "mein-cafe-2");
  assert.match((await w.seite("", { "index.html": "x" })).name, /^[a-z]+-[a-z]+-\d+$/);
});

test("Ohne Anmeldung geht nichts", async () => {
  const w = werkbank(neueApp());
  for (const [m, weg] of [["GET", "seiten"], ["POST", "seiten"], ["POST", "inhalte"], ["DELETE", "seiten/1"], ["GET", "seiten/1/nachrichten"]])
    assert.equal((await w.api(weg, m)).status, 401, weg);
  const gefaelscht = await w.holen("/_api/seiten", { headers: { authorization: `Bearer ${Date.now() + 1e9}.${"a".repeat(64)}` } });
  assert.equal(gefaelscht.status, 401);
  assert.equal((await w.api("anmelden", "POST", { name: "admin", passwort: "falsch" })).status, 401);
});

test("Anmelden wird nach 10 Fehlversuchen gebremst, auch bei gleichzeitigen", async () => {
  const w = werkbank(neueApp());
  const alle = await Promise.all(Array.from({ length: 30 }, () => w.api("anmelden", "POST", { name: "admin", passwort: "falsch" })));
  assert.equal(alle.filter((r) => r.status === 401).length, 10);
  assert.equal((await w.api("anmelden", "POST", { name: "Admin", passwort: PW })).status, 429);
});

test("Schwaches oder fehlendes Admin-Passwort sperrt alles", async () => {
  for (const passwort of [undefined, "bitte-aendern", "kurz"]) {
    const w = werkbank(neueApp({ passwort }));
    assert.ok((await w.api("status")).daten.problem);
    assert.equal((await w.api("anmelden", "POST", { name: "admin", passwort: passwort ?? "" })).status, 503);
  }
});

test("Unterseiten, 404 und Einzelseiten-App", async () => {
  const w = await fertig();
  const s = await w.seite("a", { "index.html": "start", "info.html": "info", "blog/index.html": "blog", "404.html": "weg" });
  const t = async (weg) => { const r = await w.holen(weg); return [r.status, await r.text()]; };
  assert.deepEqual(await t("/a/info"), [200, "info"]);
  assert.equal((await w.holen("/a/blog")).headers.get("location"), "/a/blog/");
  assert.deepEqual(await t("/a/blog/"), [200, "blog"]);
  assert.deepEqual(await t("/a/quatsch"), [404, "weg"]);
  await w.api(`seiten/${s.id}`, "PATCH", { spa: true });
  assert.deepEqual(await t("/a/quatsch"), [200, "start"]);
  assert.deepEqual(await t("/a/fehlt.png"), [404, "weg"]);
});

test("Verweise mit führendem Schrägstrich finden trotzdem ihre Dateien", async () => {
  const w = await fertig();
  await w.seite("a", { "index.html": `<a href="/">x</a><img src='/b.png'><script src="//cdn.test/x.js"></script><a href="/a/ok">`, "b.png": "bild" });
  assert.equal(await (await w.holen("/a/")).text(), `<a href="/a/">x</a><img src='/a/b.png'><script src="//cdn.test/x.js"></script><a href="/a/ok">`);
  const r = await w.holen("/b.png?v=1", { headers: { referer: "http://host.test/a/" } });
  assert.deepEqual([r.status, r.headers.get("location")], [307, "/a/b.png?v=1"]);
  assert.equal((await w.holen("/b.png")).status, 404);
  assert.equal((await w.holen("/b.png", { headers: { referer: "http://boese.test/a/" } })).status, 404);
});

test("Große Dateien bleiben Byte für Byte gleich, Teilstücke stimmen", async () => {
  const w = await fertig();
  const gross = new Uint8Array(3.5 * 1024 * 1024).map((_, i) => (i * 7 + (i >> 11)) & 255);
  await w.seite("v", { "film.mp4": gross, "leer.txt": "" });
  const ganz = new Uint8Array(await (await w.holen("/v/film.mp4")).arrayBuffer());
  assert.ok(Buffer.from(ganz).equals(Buffer.from(gross)));
  const stueck = async (range) => {
    const r = await w.holen("/v/film.mp4", { headers: { range } });
    return [r.status, r.headers.get("content-range"), Buffer.from(await r.arrayBuffer())];
  };
  const n = gross.length;
  let [st, cr, b] = await stueck("bytes=1048570-1048590"); // über eine Stückgrenze hinweg
  assert.deepEqual([st, cr], [206, `bytes 1048570-1048590/${n}`]);
  assert.ok(b.equals(Buffer.from(gross.subarray(1048570, 1048591))));
  [st, cr, b] = await stueck("bytes=-5");
  assert.ok(st === 206 && b.equals(Buffer.from(gross.subarray(n - 5))));
  assert.equal((await stueck(`bytes=${n}-`))[0], 416);
  assert.equal((await (await w.holen("/v/leer.txt")).text()), "");
  assert.equal((await w.api("inhalte", "POST", "x".repeat(6 * 1024 * 1024))).status, 413);
});

test("Browser-Zwischenspeicher: 304 bei gleichem Stand, neu nach Änderung", async () => {
  const w = await fertig();
  const s = await w.seite("a", { "x.css": "eins" });
  const etag = (await w.holen("/a/x.css")).headers.get("etag");
  assert.equal((await w.holen("/a/x.css", { headers: { "if-none-match": etag } })).status, 304);
  await w.api(`seiten/${s.id}/versionen`, "POST", { dateien: await w.packen({ "x.css": "zwei" }) });
  const r = await w.holen("/a/x.css", { headers: { "if-none-match": etag } });
  assert.equal(await r.text(), "zwei");
});

test("Versionen: zurückwechseln, alte fallen weg, Speicher wird frei", async () => {
  const { app, ...w } = await fertig();
  const s = await w.seite("a", { "index.html": "v0" });
  await w.api(`seiten/${s.id}/versionen`, "POST", { dateien: await w.packen({ "index.html": "v1" }), basis: s.version });
  assert.equal((await w.api(`seiten/${s.id}/versionen`, "POST", { dateien: await w.packen({ "index.html": "z" }), basis: s.version })).status, 409);
  await w.api(`seiten/${s.id}/live`, "POST", { version: s.version });
  assert.equal(await (await w.holen("/a/")).text(), "v0");
  const b = await w.seite("b", { "index.html": "b" });
  assert.equal((await w.api(`seiten/${s.id}/live`, "POST", { version: b.version })).status, 404);
  for (let i = 2; i < 25; i++) await w.api(`seiten/${s.id}/versionen`, "POST", { dateien: await w.packen({ "index.html": `v${i}` }) });
  assert.equal((await w.api(`seiten/${s.id}`)).daten.versionen.length, 20);
  app.speicher.db.alle(`UPDATE inhalte SET erstellt=0`);
  await w.api(`seiten/${s.id}`, "DELETE");
  assert.deepEqual(app.speicher.db.alle(`SELECT COUNT(*) AS n FROM brocken`)[0].n, 1);
  assert.equal(await (await w.holen("/b/")).text(), "b");
  assert.equal((await w.holen("/a/")).status, 404);
});

test("Seitenpasswort schützt jede Datei und jedes Formular", async () => {
  const w = await fertig();
  const s = await w.seite("a", { "index.html": "geheim", "bild.png": "geheim" });
  const p = await w.api(`seiten/${s.id}`, "PATCH", { passwort: "oma-inge" });
  assert.equal(p.daten.geschuetzt, true);
  assert.ok(!JSON.stringify(p.daten).includes("oma-inge"));
  for (const d of ["", "bild.png", "index.html"]) {
    const r = await w.holen(`/a/${d}`);
    assert.equal(r.status, 401);
    assert.doesNotMatch(await r.text(), /geheim/);
  }
  assert.equal((await w.holen("/a/_formular", { method: "POST", body: new URLSearchParams({ x: "1" }) })).status, 401);
  const auf = (passwort, zurueck = "bild.png") => w.holen("/a/_zugang", { method: "POST", body: new URLSearchParams({ passwort, zurueck }) });
  assert.equal((await auf("opa")).status, 401);
  const r = await auf("oma-inge");
  assert.deepEqual([r.status, r.headers.get("location")], [303, "/a/bild.png"]);
  assert.match(r.headers.get("set-cookie"), /HttpOnly; SameSite=Lax/);
  assert.equal((await auf("oma-inge", "//boese.test")).headers.get("location"), "/a/boese.test");
  const cookie = r.headers.get("set-cookie").split(";")[0];
  const offen = await w.holen("/a/", { headers: { cookie } });
  assert.equal(await offen.text(), "geheim");
  assert.match(offen.headers.get("cache-control"), /private/);
  await w.api(`seiten/${s.id}`, "PATCH", { passwort: "neu" });
  assert.equal((await w.holen("/a/", { headers: { cookie } })).status, 401);
});

test("Pause und Ablaufdatum nehmen die Seite offline", async () => {
  const w = await fertig();
  const s = await w.seite("a", { "index.html": "x" });
  for (const [k, aus, an] of [["pause", true, false], ["ablauf", Date.now() - 1, null]]) {
    await w.api(`seiten/${s.id}`, "PATCH", { [k]: aus });
    assert.equal((await w.holen("/a/")).status, 410);
    await w.api(`seiten/${s.id}`, "PATCH", { [k]: an });
    assert.equal((await w.holen("/a/")).status, 200);
  }
});

test("Formulare landen im Postfach, Bots und Umleitungen nicht", async () => {
  const w = await fertig();
  const s = await w.seite("a", { "index.html": "x" });
  const senden = (o, ip) => w.holen("/a/_formular", { method: "POST", body: new URLSearchParams(o), ip });
  assert.equal((await senden({ Name: "Mia <b>", _weiter: "danke.html" })).headers.get("location"), "/a/danke.html");
  assert.equal((await senden({ Name: "Ben", _weiter: "//boese.test" })).status, 200);
  await senden({ Name: "Bot", _honig: "x" });
  const fd = new FormData();
  fd.append("Name", "Cem"); fd.append("Tag", "Sa"); fd.append("Tag", "So");
  await w.holen("/a/_formular", { method: "POST", body: fd });
  const { daten } = await w.api(`seiten/${s.id}/nachrichten`);
  assert.deepEqual(daten.map((n) => n.felder), [{ Name: "Cem", Tag: "Sa, So" }, { Name: "Ben" }, { Name: "Mia <b>" }]);
  await w.api(`seiten/${s.id}/gelesen`, "POST");
  assert.equal((await w.api("seiten")).daten[0].neu, 0);
  let letzter;
  for (let i = 0; i < 11; i++) letzter = await senden({ a: "1" }, "9.9.9.9");
  assert.equal(letzter.status, 429);
});

test("Aufrufe: zählt Seiten, aber keine Bilder, Bots und Vorschauen", async () => {
  const w = await fertig();
  const s = await w.seite("a", { "index.html": "x", "info.html": "y", "b.png": "z" });
  for (const weg of ["/a/", "/a/", "/a/info", "/a/b.png", "/a/?_vorschau=1"]) await w.holen(weg);
  await w.holen("/a/", { headers: { "user-agent": "Googlebot/2.1" } });
  const { statistik: st } = (await w.api(`seiten/${s.id}`)).daten;
  assert.equal(st.gesamt, 3);
  assert.equal(st.verlauf.length, 30);
  assert.equal(new Set(st.verlauf.map((t) => t.tag)).size, 30);
  assert.equal(st.verlauf.at(-1).anzahl, 3);
  assert.deepEqual(st.beliebt, [{ pfad: "/", anzahl: 2 }, { pfad: "/info.html", anzahl: 1 }]);
});

test("Ungültige Eingaben werden abgelehnt", async () => {
  const w = await fertig();
  const hash = await w.inhalt("x");
  for (const pfad of ["../a", "a/../b", "a//b", "", "a/", "a\u0000b"])
    assert.equal((await w.api("seiten", "POST", { dateien: [{ pfad, hash }] })).status, 400, JSON.stringify(pfad));
  assert.equal((await w.api("seiten", "POST", { dateien: [{ pfad: "a", hash: "f".repeat(64) }] })).status, 409);
  assert.equal((await w.api("seiten", "POST", { dateien: [{ pfad: "a", hash }, { pfad: "a", hash }] })).status, 400);
  assert.equal((await w.api("seiten")).daten.length, 0);
  const s = await w.seite("a", { "index.html": "x" });
  await w.seite("b", { "index.html": "x" });
  for (const [k, st] of [[{ name: "b" }, 409], [{ name: "Ä" }, 400], [{ name: "www" }, 400], [{ domain: "host.test" }, 400], [{ domain: "quatsch" }, 400], [{ ablauf: "x" }, 400]])
    assert.equal((await w.api(`seiten/${s.id}`, "PATCH", k)).status, st, JSON.stringify(k));
  assert.equal((await w.holen("/a/%E0%A4%A")).status, 404);
});

test("Eigene Adressen: name.domain und ganz eigene Domain", async () => {
  const w = await fertig({ seitenDomain: "seiten.test" }, "https://seiten.test");
  const s = await w.seite("a", { "index.html": `<img src="/b.png">`, "b.png": "bild" });
  assert.equal(s.url, "https://a.seiten.test/");
  assert.equal(await (await w.holen("https://a.seiten.test/")).text(), `<img src="/b.png">`);
  assert.equal(await (await w.holen("https://a.seiten.test/b.png")).text(), "bild");
  assert.equal((await w.holen("https://seiten.test/a/b.png")).headers.get("location"), "https://a.seiten.test/b.png");
  assert.equal((await w.holen("https://a.seiten.test/_api/status")).status, 404, "Panel nicht auf fremden Adressen");
  await w.api(`seiten/${s.id}`, "PATCH", { domain: "https://Laden.test/" });
  assert.match(await (await w.holen("https://laden.test/")).text(), /b\.png/);
  const tls = async (d) => (await w.holen(`/_api/tls?domain=${d}`)).status;
  assert.deepEqual(await Promise.all(["seiten.test", "a.seiten.test", "laden.test", "x.seiten.test", "boese.test"].map(tls)), [200, 200, 200, 404, 404]);
});

test("Panel kommt mit strengen Schutz-Kopfzeilen", async () => {
  const w = werkbank(neueApp());
  const r = await w.holen("/");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.equal((await w.holen("/_panel/panel.js")).status, 200);
  assert.equal((await w.holen("/_panel/%2e%2e/%2e%2e/package.json")).status, 404);
});

test("Läuft als echter Webserver", async (t) => {
  const app = neueApp();
  const server = await starten({ app, port: 0 });
  t.after(() => server.close());
  const ort = `http://localhost:${server.address().port}`;
  const s = await (await fetch(`${ort}/_api/anmelden`, { method: "POST", body: JSON.stringify({ name: "admin", passwort: PW }) })).json();
  const auth = { authorization: `Bearer ${s.schluessel}` };
  const { hash } = await (await fetch(`${ort}/_api/inhalte`, { method: "POST", headers: auth, body: "<b>hi</b>" })).json();
  const seite = await (await fetch(`${ort}/_api/seiten`, { method: "POST", headers: auth, body: JSON.stringify({ name: "x", dateien: [{ pfad: "index.html", hash }] }) })).json();
  assert.equal(seite.url, `${ort}/x/`);
  assert.equal(await (await fetch(seite.url)).text(), "<b>hi</b>");
  assert.equal((await fetch(seite.url, { method: "HEAD" })).status, 200);
});

async function mitNutzern(...namen) {
  const w = await fertig();
  await w.api("admin/registrierung", "POST", { offen: false });
  const code = (await w.api("admin/einladung", "POST")).daten.einladung;
  const leute = [];
  for (const name of namen) {
    const n = werkbank(w.app);
    const r = await n.api("registrieren", "POST", { code, name, passwort: "passwort-" + name });
    assert.equal(r.status, 201, JSON.stringify(r.daten));
    n.setzen(r.daten.schluessel);
    n.id = (await n.api("ich")).daten.id;
    leute.push(n);
  }
  return [w, code, ...leute];
}

test("Einladung: nur mit gültigem Link, Namen sind eindeutig", async () => {
  const [w, code] = await mitNutzern("Mia");
  const neu = async (k) => (await werkbank(w.app).api("registrieren", "POST", { code, name: "Ben", passwort: "12345678", ...k })).status;
  assert.equal(await neu({ code: "falsch" }), 403);
  assert.equal(await neu({ code: undefined }), 403);
  assert.equal(await neu({ name: "MIA" }), 409);
  assert.equal(await neu({ name: "admin" }), 409);
  assert.equal(await neu({ name: "<b>" }), 400);
  assert.equal(await neu({ passwort: "kurz" }), 400);
  assert.equal(await neu({ nurPruefen: true }), 200);
  await w.api("admin/einladung", "DELETE");
  assert.equal(await neu({}), 403);
  assert.equal((await w.api("admin/uebersicht")).daten.nutzer.length, 2);
});

test("Offene Registrierung: jeder kann ein Konto anlegen, der Admin kann sie schließen", async () => {
  const w = await fertig();
  const neu = (name) => werkbank(w.app).api("registrieren", "POST", { name, passwort: "12345678" });
  assert.equal((await w.api("status")).daten.offen, true);
  const r = await neu("Mia");
  assert.equal(r.status, 201);
  const mia = werkbank(w.app);
  mia.setzen(r.daten.schluessel);
  assert.equal((await mia.api("ich")).daten.admin, false);
  assert.equal((await mia.api("admin/registrierung", "POST", { offen: false })).status, 403);
  await w.api("admin/registrierung", "POST", { offen: false });
  assert.equal((await w.api("status")).daten.offen, false);
  assert.equal((await neu("Ben")).status, 403);
});

test("Admin-Link: ohne Passwort hinein, erneuern macht alten Link und alte Sitzungen ungültig", async () => {
  const LINK = "L".repeat(43);
  const app = neueApp({ adminLink: LINK });
  const w = werkbank(app);
  const auf = (code, a = app) => werkbank(a).api("adminlink", "POST", { code });
  for (const falsch of ["falsch", "", undefined, null]) assert.equal((await auf(falsch)).status, 403);
  const r = await auf(LINK);
  assert.equal(r.status, 200);
  w.setzen(r.daten.schluessel);
  assert.equal((await w.api("ich")).daten.admin, true);
  const neu = (await w.api("admin/adminlink", "POST")).daten;
  assert.equal((await w.api("ich")).status, 401);
  assert.equal((await auf(LINK)).status, 403);
  assert.equal((await auf(neu.code)).status, 200);
  w.setzen(neu.schluessel);
  assert.equal((await w.api("ich")).status, 200);
  const wieder = (adminLink) => new App({ db: app.speicher.db, dateien: panelDateien(), passwort: PW, adminLink, maxDatei: 1e6 });
  assert.equal((await auf(neu.code, wieder(LINK))).status, 200, "Neustart ändert nichts");
  assert.equal((await auf("N".repeat(43), wieder("N".repeat(43)))).status, 200);
  assert.equal((await werkbank(neueApp()).api("adminlink", "POST", { code: "null" })).status, 403, "ohne Link kein Zugang");
  for (let i = 0; i < 10; i++) await auf("falsch");
  assert.equal((await auf(LINK)).status, 429);
});

test("Admin sieht alle Anfragen und alle Nachrichten", async () => {
  const [w, , mia] = await mitNutzern("Mia");
  const s = await mia.seite("mias", { "index.html": "x", "b.png": "z" });
  for (const weg of ["/mias/", "/mias/b.png", "/mias/fehlt", "/mias/?_vorschau=1"]) await w.holen(weg);
  await w.holen("/mias/_formular", { method: "POST", body: new URLSearchParams({ Name: "Cem" }) });
  const [z] = (await w.api("seiten?alle=1")).daten;
  assert.deepEqual([z.anfragen, z.aufrufe], [4, 1]);
  const { anfragen } = (await w.api("admin/uebersicht")).daten;
  assert.deepEqual([anfragen.gesamt, anfragen.verlauf.at(-1).anzahl], [4, 4]);
  const [n] = (await w.api("admin/nachrichten")).daten;
  assert.deepEqual([n.name, n.felder, n.seite], ["mias", { Name: "Cem" }, s.id]);
  assert.equal((await mia.api("admin/nachrichten")).status, 403);
});

test("Nutzer sehen nur eigene Seiten, der Admin sieht alle", async () => {
  const [w, , mia, ben] = await mitNutzern("Mia", "Ben");
  const s = await mia.seite("mias", { "index.html": "x" });
  await ben.seite("bens", { "index.html": "y" });
  assert.deepEqual((await mia.api("seiten?alle=1")).daten.map((x) => x.name), ["mias"]);
  const alle = (await w.api("seiten?alle=1")).daten;
  assert.deepEqual(alle.map((x) => x.besitzer.name).sort(), ["Ben", "Mia"]);
  for (const [weg, m, d] of [["", "GET"], ["", "DELETE"], ["", "PATCH", { name: "z" }], ["/nachrichten", "GET"], ["/live", "POST", { version: 1 }], ["/versionen/1", "GET"]])
    assert.equal((await ben.api(`seiten/${s.id}${weg}`, m, d)).status, 404, m + weg);
  for (const [weg, m] of [["uebersicht", "GET"], ["einladung", "POST"], ["nutzer/1", "DELETE"], ["nutzer/2/link", "POST"]])
    assert.equal((await ben.api(`admin/${weg}`, m)).status, 403, weg);
  assert.equal((await ben.api(`seiten/${(await ben.api("seiten")).daten[0].id}`, "PATCH", { domain: "x.de" })).status, 403);
  assert.equal((await w.api(`seiten/${s.id}`)).status, 200);
  assert.equal((await ben.api(`seiten/${(await ben.api("seiten")).daten[0].id}`, "PATCH", { name: "mias" })).status, 409);
});

test("Sperren nimmt Konto und Seiten offline, Löschen räumt alles weg", async () => {
  const [w, , mia] = await mitNutzern("Mia");
  const s = await mia.seite("mias", { "index.html": "x" });
  await w.api(`seiten/${s.id}`, "PATCH", { sperre: true });
  assert.equal((await w.holen("/mias/")).status, 410);
  assert.equal((await mia.api(`seiten/${s.id}`, "PATCH", { sperre: false })).status, 403);
  await w.api(`seiten/${s.id}`, "PATCH", { sperre: false });
  assert.equal((await w.holen("/mias/")).status, 200);
  await w.api(`admin/nutzer/${mia.id}`, "PATCH", { gesperrt: true });
  assert.equal((await mia.api("seiten")).status, 401);
  assert.equal((await w.holen("/mias/")).status, 410);
  assert.equal((await mia.api("anmelden", "POST", { name: "Mia", passwort: "passwort-Mia" })).status, 403);
  await w.api(`admin/nutzer/${mia.id}`, "DELETE");
  assert.equal((await w.holen("/mias/")).status, 404);
  assert.equal((await w.api("admin/nutzer/1", "DELETE")).status, 400);
  assert.ok((await w.api("admin/uebersicht")).daten.aktivitaet.some((a) => a.art === "seite" && a.wer === "Mia"));
});

test("Passwort: ändern, per Link zurücksetzen, Notausgang für den Admin", async () => {
  const [w, , mia] = await mitNutzern("Mia");
  assert.equal((await mia.api("ich", "PATCH", { altes: "falsch", passwort: "neues-passwort" })).status, 400);
  assert.equal((await mia.api("ich", "PATCH", { altes: "passwort-Mia", passwort: "neues-passwort" })).status, 200);
  assert.equal((await mia.api("ich")).status, 401, "alte Sitzung ist weg");
  const { code } = (await w.api(`admin/nutzer/${mia.id}/link`, "POST")).daten;
  assert.equal((await mia.api("zuruecksetzen", "POST", { code: `${mia.id}-falsch`, passwort: "drittes-passwort" })).status, 403);
  assert.equal((await mia.api("zuruecksetzen", "POST", { code, passwort: "drittes-passwort" })).status, 200);
  assert.equal((await mia.api("zuruecksetzen", "POST", { code, passwort: "viertes-passwort" })).status, 403);
  assert.equal((await mia.api("anmelden", "POST", { name: "mia", passwort: "drittes-passwort" })).status, 200);

  assert.equal((await w.api("ich")).daten.startpasswort, true);
  const r = await w.api("ich", "PATCH", { name: "Chef", passwort: "chef-passwort" });
  w.setzen(r.daten.schluessel);
  assert.deepEqual([(await w.api("ich")).daten.name, (await w.api("ich")).daten.startpasswort], ["Chef", false]);
  const an = async (app, passwort) => (await werkbank(app).api("anmelden", "POST", { name: "chef", passwort })).status;
  assert.equal(await an(w.app, PW), 401);
  const wieder = (passwort) => new App({ db: w.app.speicher.db, dateien: panelDateien(), passwort, maxDatei: 1e6 });
  assert.equal(await an(wieder(PW), "chef-passwort"), 200, "Neustart ändert nichts");
  assert.equal(await an(wieder("ganz-neues-start"), "ganz-neues-start"), 200);
});

test("Speicherplatz pro Person ist begrenzt", async () => {
  const [w, , mia] = await mitNutzern("Mia");
  await w.api(`admin/nutzer/${mia.id}`, "PATCH", { limit: 1 });
  const dateien = await mia.packen({ "index.html": "x", "gross.bin": new Uint8Array(1.2e6) });
  assert.equal((await mia.api("seiten", "POST", { dateien })).status, 507);
  assert.equal((await mia.api("seiten", "POST", { dateien: dateien.slice(0, 1) })).status, 201);
});

test("Getrennte Adressen: Panel und Seiten berühren sich nicht", async () => {
  const w = await fertig({ seitenWorker: "seiten" }, "https://reinwurf.konto.test");
  const s = await w.seite("a", { "index.html": `<img src="/b.png">`, "b.png": "bild" });
  assert.equal(s.url, "https://seiten.konto.test/a/");
  assert.equal(await (await w.holen(s.url)).text(), `<img src="/a/b.png">`);
  assert.equal((await w.holen("https://reinwurf.konto.test/a/x?y=1")).headers.get("location"), "https://seiten.konto.test/a/x?y=1");
  for (const weg of ["/", "/_api/status", "/_panel/panel.js"]) assert.equal((await w.holen("https://seiten.konto.test" + weg)).status, 404, weg);
  assert.equal((await w.holen("https://seiten.konto.test/b.png", { headers: { referer: s.url } })).headers.get("location"), "/a/b.png");
});
