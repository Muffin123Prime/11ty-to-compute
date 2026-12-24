import { abmelden, angemeldet, anmelden, beiAbmelden, hochladen, inhaltHolen, ruf, status } from "./netz.js";
import { ausAblage, ausAuswahl, einpacken } from "./einpacken.js";
import { aktion, datum, dialog, fragen, groesse, h, kopieren, mal, meldung, speichernUnter, vor, zahl, zeitpunkt } from "./helfer.js";
import { zipSchreiben } from "./zip.js";
import { VORLAGEN } from "./vorlagen.js";
import { editor } from "./editor.js";
import qrcode from "./qrcode.mjs";

const app = document.getElementById("app");
let umgebung = {};
let laeuft = false; // gerade wird etwas hochgeladen
let ansicht = 0; // verhindert, dass eine langsame alte Antwort die neue Ansicht überschreibt
let ungespeichert = () => false;

// ---------- Start ----------
beiAbmelden(() => zeigen());
window.addEventListener("hashchange", () => zeigen());
window.addEventListener("beforeunload", (e) => (laeuft || ungespeichert()) && e.preventDefault());

let letzterWeg = location.hash;
async function zeigen() {
  if (location.hash !== letzterWeg && ungespeichert()) {
    const ziel = location.hash;
    history.replaceState(null, "", letzterWeg || "#/");
    if (!(await fragen("Änderungen verwerfen?", "Du hast im Editor etwas geändert und noch nicht gespeichert.", "Verwerfen"))) return;
    history.replaceState(null, "", ziel || "#/");
  }
  letzterWeg = location.hash;
  ungespeichert = () => false;
  const nr = ++ansicht;
  if (umgebung.problem) return app.replaceChildren(einrichtung(umgebung.problem));
  if (!angemeldet()) return app.replaceChildren(anmeldung());
  const [, id, reiter] = /^#\/seite\/(\d+)(?:\/(\w+))?/.exec(location.hash) ?? [];
  try {
    const neu = id ? await detail(Number(id), reiter ?? "ueberblick") : await start();
    if (nr === ansicht) app.replaceChildren(...neu);
  } catch (e) {
    if (nr !== ansicht || !angemeldet()) return;
    app.replaceChildren(kopfzeile(), h("main.schmal", h("h1", "Das hat nicht geklappt"), h("p", e.message),
      h("div.reihe", h("button.voll", { onclick: () => zeigen() }, "Nochmal versuchen"), h("a.knopf", { href: "#/" }, "Zur Übersicht"))));
  }
}
const gehe = (weg) => (location.hash === weg ? zeigen() : (location.hash = weg));

const zeichen = () => h("span.zeichen", { "aria-hidden": "true" }, h("i"));

function einrichtung(problem) {
  return h("main.schmal.mitte", zeichen(), h("h1", "Fast fertig"), h("p", problem),
    h("p.leise", "Bei Cloudflare: Workers & Pages → dein Worker → Settings → Variables and Secrets → ADMIN_PASSWORT als „Secret“ eintragen. Auf einem eigenen Server: die Umgebungsvariable ADMIN_PASSWORT setzen."));
}

function anmeldung() {
  const feld = h("input", { type: "password", name: "passwort", required: true, autocomplete: "current-password", autofocus: true });
  return h("main.schmal.mitte", zeichen(), h("h1", "Reinwurf"), h("p", "Datei rein, Website fertig."),
    h("form", { onsubmit: aktion(async () => {
      await anmelden(feld.value);
      zeigen();
    }) }, h("label", "Dein Passwort", feld), h("button.voll", "Anmelden")));
}

function kopfzeile() {
  return h("header.kopf", h("a.marke", { href: "#/" }, zeichen(), "Reinwurf"), 
    h("button.still", { onclick: () => (abmelden(), zeigen()) }, "Abmelden"));
}

// ---------- Übersicht ----------
async function start() {
  const { seiten, belegt } = await ruf("seiten");
  const suche = h("input.suche", { type: "search", placeholder: "Seite suchen", "aria-label": "Seite suchen", oninput: () => {
    for (const k of liste.children) k.hidden = !k.dataset.name.includes(suche.value.trim().toLowerCase());
  } });
  const liste = h("ul.seiten", seiten.map(karte));
  return [
    kopfzeile(),
    h("main",
      einwurf({ gross: true, los: (dateien) => neueSeite(dateien) }),
      h("div.nebenwege",
        h("button", { onclick: codeEinfuegen }, "Code einfügen"),
        h("button", { onclick: vorlageWaehlen }, "Mit einer Vorlage anfangen")),
      h("section",
        h("div.zeile", h("h2", "Deine Seiten"), seiten.length > 6 ? suche : seiten.length > 0 && h("span.leise", `${groesse(belegt)} belegt`)),
        seiten.length ? liste : h("p.leise", "Noch nichts da. Wirf oben eine Datei rein, dann erscheint hier deine erste Seite."),
        seiten.length > 0 && h("button.sichern", { onclick: aktion(() => allesSichern(seiten)) }, "Alle Seiten als ZIP sichern"))),
  ];
}

function zustand(s) {
  if (s.pause) return h("span.zustand.aus", "Pausiert");
  if (!s.online) return h("span.zustand.aus", "Abgelaufen");
  return h("span.zustand", s.geschuetzt ? "Online, mit Passwort" : "Online");
}
const kurz = (url) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

const vorschau = (s, extra = {}) => h("iframe", {
  // Ohne eigene Adressen darf die Vorschau nicht an die Daten des Panels.
  sandbox: umgebung.eigeneAdressen ? "allow-scripts allow-same-origin allow-forms" : "allow-scripts allow-forms",
  src: `${s.vorschau}?_vorschau=${s.version}`, loading: "lazy", title: `Vorschau von ${s.name}`, ...extra,
});

function karte(s) {
  const ziel = `#/seite/${s.id}`;
  return h("li.karte", { "data-name": s.name },
    h("a.bild", { href: ziel, tabindex: "-1", "aria-hidden": "true" }, vorschau(s, { tabindex: "-1" })),
    h("div.text",
      h("h3", h("a", { href: ziel }, s.name)),
      h("a.adresse", { href: s.url, target: "_blank", rel: "noopener noreferrer" }, kurz(s.url)),
      h("p.leise", zustand(s), h("span", mal(s.woche, "Aufruf", "Aufrufe"), " in 7 Tagen"),
        s.neu > 0 && h("a.neu", { href: `${ziel}/nachrichten` }, mal(s.neu, "neue Nachricht", "neue Nachrichten")))),
    h("button", { onclick: () => kopieren(s.url), "aria-label": `Link von ${s.name} kopieren` }, "Link kopieren"));
}

// ---------- Einwurf ----------
let aktuellerEinwurf = null;

function einwurf({ gross, titel = "Wirf deine Website hier rein", hinweis = "HTML-Datei, ganzer Ordner oder ZIP. Danach hast du sofort einen Link.", los }) {
  const datei = h("input", { type: "file", multiple: true, hidden: true, onchange: () => nehmen(ausAuswahl(datei.files), datei) });
  const ordner = h("input", { type: "file", hidden: true, webkitdirectory: "", onchange: () => nehmen(ausAuswahl(ordner.files), ordner) });
  ordner.webkitdirectory = true;
  const balken = h("div.balken", { role: "progressbar", "aria-label": "Hochladen", "aria-valuemin": "0", "aria-valuemax": "100", hidden: true }, h("i"));
  const text = h("p.erklaerung", hinweis);
  const wurzel = h(`section.einwurf${gross ? ".gross" : ""}`,
    h("div.schlitz", { "aria-hidden": "true" }, h("i.blatt"), h("i.spalt")),
    h("div.inhalt", h(gross ? "h1" : "h2", titel), text, balken,
      h("div.reihe",
        h("button.dunkel", { type: "button", onclick: () => datei.click() }, "Datei wählen"),
        h("button.rand", { type: "button", onclick: () => ordner.click() }, "Ordner wählen"))),
    datei, ordner);

  async function nehmen(quelle, feld) {
    if (laeuft) return;
    laeuft = true;
    wurzel.classList.add("schluckt");
    for (const b of wurzel.querySelectorAll("button")) b.disabled = true;
    try {
      const liste = await quelle;
      if (!liste.length) return;
      text.textContent = "Wird ausgepackt …";
      const paket = await einpacken(liste);
      balken.hidden = false;
      text.textContent = `${mal(paket.dateien.length, "Datei wird", "Dateien werden")} hochgeladen …`;
      const dateien = await hochladen(paket.dateien, (f) => {
        balken.firstChild.style.width = `${f * 100}%`;
        balken.setAttribute("aria-valuenow", Math.round(f * 100));
      });
      laeuft = false;
      await los({ dateien, name: paket.name });
    } catch (e) {
      console.error(e);
      meldung(e.message || "Das hat nicht geklappt.", "fehler");
    } finally {
      laeuft = false;
      if (feld) feld.value = "";
      wurzel.classList.remove("schluckt");
      for (const b of wurzel.querySelectorAll("button")) b.disabled = false;
      balken.hidden = true;
      text.textContent = hinweis;
    }
  }
  wurzel.nehmen = nehmen;
  aktuellerEinwurf = wurzel;
  return wurzel;
}

// Man darf überall auf der Seite loslassen, nicht nur im gelben Feld.
let tiefe = 0;
const mitDateien = (e) => e.dataTransfer?.types.includes("Files");
const ziel = () => (aktuellerEinwurf?.isConnected && !document.querySelector("dialog[open]") ? aktuellerEinwurf : null);
addEventListener("dragenter", (e) => mitDateien(e) && ++tiefe && ziel()?.classList.add("bereit"));
addEventListener("dragleave", (e) => mitDateien(e) && --tiefe <= 0 && ziel()?.classList.remove("bereit"));
addEventListener("dragover", (e) => mitDateien(e) && e.preventDefault());
addEventListener("drop", (e) => {
  if (!mitDateien(e)) return;
  e.preventDefault();
  tiefe = 0;
  const z = ziel();
  z?.classList.remove("bereit");
  if (z) z.nehmen(ausAblage(e.dataTransfer));
  else if (angemeldet()) meldung("Zum Reinwerfen bitte auf „Überblick“ oder die Startseite gehen.");
});

async function neueSeite({ dateien, name }, notiz = "Erste Version") {
  const s = await ruf("seiten", { method: "POST", daten: { name, dateien, notiz } });
  fertigDialog(s);
  gehe(`#/seite/${s.id}`);
}
const alsDatei = (html) => [{ pfad: "index.html", blob: new Blob([html], { type: "text/html" }) }];

function fertigDialog(s) {
  const d = dialog("Deine Website ist online",
    h("p", h("a.gross", { href: s.url, target: "_blank", rel: "noopener noreferrer" }, kurz(s.url))),
    h("div.reihe", h("button.voll", { onclick: () => kopieren(s.url) }, "Link kopieren"), teilenKnopf(s)),
    qr(s.url),
    h("form", { onsubmit: aktion(async () => {
      const neu = await ruf(`seiten/${s.id}`, { method: "PATCH", daten: { name: feld.value.trim().toLowerCase() } });
      d.close();
      await zeigen();
      fertigDialog(neu);
    }) }, h("label", "Anderer Name im Link?", h("div.reihe.eng", namensfeld(s.name), h("button", "Ändern")))));
  const feld = d.querySelector("input[name=name]");
}
const namensfeld = (wert) => h("input", {
  name: "name", value: wert, required: true, pattern: "[a-z0-9]([a-z0-9\\-]*[a-z0-9])?", maxLength: 50, autocapitalize: "none", spellcheck: false,
  title: "Kleinbuchstaben, Zahlen und Bindestriche",
});

const teilenKnopf = (s) => navigator.share && h("button", { onclick: () => navigator.share({ url: s.url, title: s.name }).catch(() => {}) }, "Teilen");

function qr(url) {
  const q = qrcode(0, "M");
  q.addData(url);
  q.make();
  const bild = h("img.qr", { src: q.createDataURL(8, 32), alt: `QR-Code zu ${kurz(url)}` });
  return h("figure", bild, h("figcaption", h("button.still", { type: "button", onclick: () => {
    const c = h("canvas", { width: bild.naturalWidth, height: bild.naturalHeight });
    c.getContext("2d").drawImage(bild, 0, 0);
    c.toBlob((b) => speichernUnter(b, "qr-code.png"));
  } }, "QR-Code speichern")));
}

function codeEinfuegen() {
  const feld = h("textarea.code", { rows: 14, required: true, spellcheck: false, placeholder: "<!doctype html> …", "aria-label": "HTML-Code" });
  const d = dialog("Code einfügen",
    h("p", "Füg hier den HTML-Code ein, zum Beispiel aus einem KI-Chat."),
    h("form", { onsubmit: aktion(async () => {
      // KI-Antworten kommen oft mit ```html drumherum.
      const block = /```(?:html)?\s*\n([\s\S]*?)```/i.exec(feld.value);
      const html = (block?.[1] ?? feld.value).trim();
      if (!/<[a-z!]/i.test(html)) throw new Error("Das sieht nicht nach HTML aus. Es sollte mit <!doctype html> oder <html> anfangen.");
      const paket = await einpacken(alsDatei(html));
      const dateien = await hochladen(paket.dateien);
      d.close();
      await neueSeite({ dateien, name: paket.name });
    }) }, feld, h("button.voll", "Online stellen")));
  feld.focus();
}

function vorlageWaehlen() {
  const d = dialog("Womit willst du anfangen?", h("ul.vorlagen", VORLAGEN.map((v) =>
    h("li", h("button", { onclick: aktion(async () => {
      const dateien = await hochladen(alsDatei(v.html));
      const s = await ruf("seiten", { method: "POST", daten: { name: v.name, dateien, notiz: `Vorlage „${v.name}“` } });
      d.close();
      meldung("Deine Seite ist online. Hier kannst du sie bearbeiten.");
      gehe(`#/seite/${s.id}/dateien`);
    }) }, h("b", v.name), h("span", v.text))))));
}

// ---------- Eine Seite ----------
const REITER = [["ueberblick", "Überblick"], ["dateien", "Bearbeiten"], ["versionen", "Versionen"], ["nachrichten", "Nachrichten"], ["einstellungen", "Einstellungen"]];

async function detail(id, reiter) {
  const s = await ruf(`seiten/${id}`);
  const inhalte = { ueberblick, dateien, versionen, nachrichten, einstellungen };
  if (!inhalte[reiter]) reiter = "ueberblick";
  return [
    kopfzeile(),
    h("main",
      h("a.zurueck", { href: "#/" }, "← Alle Seiten"),
      h("div.zeile", h("h1", s.name), zustand(s)),
      h("div.adresszeile", h("a.adresse", { href: s.url, target: "_blank", rel: "noopener noreferrer" }, kurz(s.url)),
        h("div.reihe",
          h("button.voll", { onclick: () => kopieren(s.url) }, "Link kopieren"),
          h("button", { onclick: () => dialog("QR-Code", qr(s.url)) }, "QR-Code"),
          teilenKnopf(s))),
      h("nav.reiter", { "aria-label": "Bereiche" }, REITER.map(([k, t]) =>
        h("a", { href: `#/seite/${id}/${k}`, "aria-current": k === reiter ? "page" : null }, t,
          k === "nachrichten" && s.nachrichten.neu > 0 && h("b.zaehler", { "aria-label": `${s.nachrichten.neu} neu` }, zahl(s.nachrichten.neu))))),
      await inhalte[reiter](s)),
  ];
}

const neueVersion = async (s, dateien, notiz) => {
  await ruf(`seiten/${s.id}/versionen`, { method: "POST", daten: { dateien, notiz } });
  meldung("Neue Version ist online");
  await zeigen();
};

function ueberblick(s) {
  return h("div.spalten",
    h("div",
      h("div.schaufenster", vorschau(s)),
      s.domain && h("p.leise", "Die Vorschau zeigt die Seite unter ihrer Grundadresse ", h("a", { href: s.vorschau, target: "_blank", rel: "noopener noreferrer" }, kurz(s.vorschau)), ".")),
    h("div",
      einwurf({ titel: "Neue Version reinwerfen", hinweis: "Ersetzt den jetzigen Stand. Der Link bleibt gleich.", los: ({ dateien }) => neueVersion(s, dateien, "Neu hochgeladen") }),
      besucher(s),
      h("button", { onclick: aktion(async () => speichernUnter(zipSchreiben(await holen(s.dateiliste)), `${s.name}.zip`)) }, "Seite als ZIP herunterladen")));
}

function besucher({ statistik: { verlauf, gesamt, beliebt } }) {
  const max = Math.max(1, ...verlauf.map((t) => t.anzahl));
  const monat = verlauf.reduce((n, t) => n + t.anzahl, 0);
  const tagText = (t) => new Date(`${t}T12:00:00`).toLocaleDateString("de-DE", { day: "numeric", month: "short" });
  const ansage = h("p.leise", { "aria-live": "off" }, `${zahl(gesamt)} insgesamt`);
  return h("section.besucher",
    h("h2", mal(monat, "Aufruf", "Aufrufe"), " in 30 Tagen"), ansage,
    h("div.verlauf", { role: "img", "aria-label": `Aufrufe pro Tag, höchster Wert ${max}` }, verlauf.map((t) => {
      const zeigenTag = () => (ansage.textContent = `${tagText(t.tag)}: ${mal(t.anzahl, "Aufruf", "Aufrufe")}`);
      return h("span", { onpointerenter: zeigenTag, onpointerdown: zeigenTag }, h("i", { style: `height:${(t.anzahl / max) * 100}%` }));
    })),
    h("div.zeile.leise", h("span", tagText(verlauf[0].tag)), h("span", "heute")),
    beliebt.length > 1 && h("table", h("caption", "Beliebteste Unterseiten"), h("tbody", beliebt.map((b) => h("tr", h("td", b.pfad), h("td", zahl(b.anzahl)))))));
}

const holen = async (liste, vorsatz = "") => {
  const fertig = [];
  for (const d of liste) fertig.push({ pfad: vorsatz + d.pfad, daten: await inhaltHolen(d.hash) });
  return fertig;
};
async function allesSichern(seiten) {
  meldung("Wird eingepackt …");
  const alles = [];
  for (const s of seiten) alles.push(...(await holen((await ruf(`seiten/${s.id}`)).dateiliste, `${s.name}/`)));
  speichernUnter(zipSchreiben(alles), `reinwurf-${new Date().toISOString().slice(0, 10)}.zip`);
}

function dateien(s) {
  const e = editor(s, vorschau);
  ungespeichert = e.ungespeichert;
  return e.element;
}

function versionen(s) {
  return h("section.schmaler", h("p.leise", "Jedes Hochladen und jedes Speichern legt eine Version an. Die letzten 20 bleiben erhalten."),
    h("ol.liste", s.versionen.map((v) => h("li",
      h("div", h("b", v.notiz || "Version"), h("span.leise", `${zeitpunkt(v.erstellt)}, ${mal(v.dateien, "Datei", "Dateien")}, ${groesse(v.bytes)}`)),
      h("div.reihe",
        h("button.still", { onclick: aktion(async () => {
          const { dateien } = await ruf(`seiten/${s.id}/versionen/${v.id}`);
          speichernUnter(zipSchreiben(await holen(dateien)), `${s.name}-${v.id}.zip`);
        }) }, "Herunterladen"),
        v.id === s.version ? h("span.zustand", "Online") : h("button", { onclick: aktion(async () => {
          await ruf(`seiten/${s.id}/live`, { method: "POST", daten: { version: v.id } });
          meldung("Diese Version ist jetzt online");
          await zeigen();
        }) }, "Diese nehmen"))))));
}

async function nachrichten(s) {
  const liste = await ruf(`seiten/${s.id}/nachrichten`);
  if (s.nachrichten.neu) ruf(`seiten/${s.id}/gelesen`, { method: "POST" }).catch(() => {});
  const beispiel = `<form method="post" action="_formular">\n  <label>Name <input name="Name"></label>\n  <label>Nachricht <textarea name="Nachricht"></textarea></label>\n  <button>Abschicken</button>\n</form>`;
  const anleitung = h("details", { open: !liste.length }, h("summary", "So baust du ein Formular ein"),
    h("p", "Setz diesen Code in deine Seite. Was Besucher abschicken, landet dann hier."),
    h("pre", beispiel), h("button", { onclick: () => navigator.clipboard?.writeText(beispiel).then(() => meldung("Code kopiert")) }, "Code kopieren"),
    h("p.leise", "Auf Unterseiten in einem Ordner nimm action=\"../_formular\"."));
  if (!liste.length) return h("section.schmaler", h("p", "Noch keine Nachrichten."), anleitung);
  return h("section.schmaler",
    h("div.zeile", h("span.leise", mal(liste.length, "Nachricht", "Nachrichten")), h("button.still", { onclick: () => alsTabelle(s, liste) }, "Als Tabelle speichern")),
    h("ul.liste", liste.map((n) => {
      const zeile = h("li.nachricht", h("div",
        h("span.leise", vor(n.erstellt), !n.gelesen && h("b.neu", " neu")),
        h("dl", Object.entries(n.felder).map(([k, v]) => [h("dt", k), h("dd", v || "–")]))),
        h("button.still", { onclick: aktion(async () => {
          if (!(await fragen("Nachricht löschen?", "Das lässt sich nicht rückgängig machen.", "Löschen"))) return;
          await ruf(`seiten/${s.id}/nachrichten/${n.id}`, { method: "DELETE" });
          zeile.remove();
        }) }, "Löschen"));
      return zeile;
    })), anleitung);
}
function alsTabelle(s, liste) {
  const spalten = [...new Set(liste.flatMap((n) => Object.keys(n.felder)))];
  // Ein Apostroph vor =, +, - und @: Sonst würde Excel fremde Eingaben als Formel ausführen.
  const zelle = (w = "") => `"${String(w).replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""')}"`;
  const zeilen = [["Zeit", ...spalten], ...liste.map((n) => [zeitpunkt(n.erstellt), ...spalten.map((k) => n.felder[k])])];
  speichernUnter(new Blob(["\ufeff" + zeilen.map((z) => z.map(zelle).join(";")).join("\r\n")], { type: "text/csv" }), `${s.name}-nachrichten.csv`);
}

function einstellungen(s) {
  const aendern = async (daten, text = "Gespeichert") => {
    await ruf(`seiten/${s.id}`, { method: "PATCH", daten });
    meldung(text);
    await zeigen();
  };
  const block = (titel, text, ...inhalt) => h("section.einstellung", h("div", h("h2", titel), h("p.leise", text)), h("div", ...inhalt));
  const formular = (daten, ...inhalt) => h("form", { onsubmit: aktion((e) => aendern(daten(new FormData(e.currentTarget)))) }, ...inhalt);
  const morgen = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  // Ablauf gilt bis zum Ende des gewählten Tages in deiner Zeitzone.
  const ablaufTag = s.ablauf ? new Date(s.ablauf).toLocaleDateString("sv-SE") : "";

  return h("div",
    block("Name", "Er steht im Link. Der alte Link geht danach nicht mehr.",
      formular((f) => ({ name: f.get("name").trim().toLowerCase() }), h("div.reihe.eng", namensfeld(s.name), h("button", "Ändern")))),
    block("Passwort", s.geschuetzt ? "Besucher müssen ein Passwort eingeben." : "Ohne Passwort kann jeder mit dem Link die Seite sehen.",
      formular((f) => ({ passwort: f.get("pw") }), h("div.reihe.eng",
        h("input", { name: "pw", type: "text", required: true, autocomplete: "off", placeholder: s.geschuetzt ? "Neues Passwort" : "Passwort festlegen", "aria-label": "Passwort für Besucher" }),
        h("button", "Speichern"))),
      s.geschuetzt && h("button.still", { onclick: aktion(() => aendern({ passwort: null }, "Passwort entfernt")) }, "Passwort entfernen")),
    block("Pausieren", s.pause ? "Die Seite ist gerade für niemanden sichtbar." : "Nimmt die Seite offline, ohne etwas zu löschen.",
      h("button", { onclick: aktion(() => aendern({ pause: !s.pause }, s.pause ? "Wieder online" : "Pausiert")) }, s.pause ? "Wieder online nehmen" : "Offline nehmen")),
    block("Ablaufdatum", s.ablauf ? `Online bis ${datum(s.ablauf)}, danach nicht mehr sichtbar.` : "Danach ist die Seite automatisch nicht mehr sichtbar. Gelöscht wird nichts.",
      formular((f) => ({ ablauf: f.get("tag") ? new Date(`${f.get("tag")}T23:59:59`).getTime() : null }), h("div.reihe.eng",
        h("input", { name: "tag", type: "date", min: morgen, value: ablaufTag, "aria-label": "Letzter Tag online" }), h("button", "Speichern")))),
    block("Eigene Domain", "Zum Beispiel meine-seite.de. Die Domain musst du besitzen und auf Reinwurf zeigen lassen. Wie das geht, steht in der Anleitung (LIESMICH.md).",
      formular((f) => ({ domain: f.get("domain") }), h("div.reihe.eng",
        h("input", { name: "domain", value: s.domain ?? "", placeholder: "meine-seite.de", autocapitalize: "none", spellcheck: false, inputMode: "url", "aria-label": "Domain" }), h("button", "Speichern")))),
    block("App mit eigenen Unterseiten", "Für React, Vue und Ähnliches: Unbekannte Adressen öffnen die Startseite statt einer Fehlermeldung.",
      h("button", { onclick: aktion(() => aendern({ spa: !s.spa })) }, s.spa ? "Ausschalten" : "Einschalten")),
    block("Löschen", "Entfernt die Seite mit allen Versionen und Nachrichten für immer.",
      h("button.gefahr", { onclick: aktion(async () => {
        if (!(await fragen(`„${s.name}“ löschen?`, "Alle Versionen, Aufrufzahlen und Nachrichten sind dann weg. Das lässt sich nicht rückgängig machen.", "Endgültig löschen"))) return;
        await ruf(`seiten/${s.id}`, { method: "DELETE" });
        meldung("Seite gelöscht");
        gehe("#/");
      }) }, "Seite löschen")));
}

// ---------- los geht's ----------
try {
  umgebung = await status();
  await zeigen();
} catch {
  app.replaceChildren(h("main.schmal.mitte", h("h1", "Keine Verbindung"), h("p", "Der Server antwortet nicht."),
    h("button.voll", { onclick: () => location.reload() }, "Nochmal versuchen")));
}
