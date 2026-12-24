import { abmelden, angemeldet, bekannt, beiAbmelden, hochladen, inhaltHolen, ruf, sitzung, status } from "./netz.js";
import { ausAblage, ausAuswahl, einpacken } from "./einpacken.js";
import { aktion, datum, dialog, fragen, groesse, h, kopieren, mal, meldung, speichernUnter, teilen, vor, zahl, zeitpunkt } from "./helfer.js";
import { zipSchreiben } from "./zip.js";
import { VORLAGEN } from "./vorlagen.js";
import { editor } from "./editor.js";
import { buehne, konfetti } from "./buehne.js";
import { admin } from "./admin.js";
import qrcode from "./qrcode.mjs";

const app = document.getElementById("app");
let umgebung = {};
let ich = null;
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
  if (umgebung.problem) return tauschen(nr, [einrichtung(umgebung.problem)]);
  const [, wo, was, extra] = /^#\/(\w+)(?:\/([\w-]+))?(?:\/(\w+))?/.exec(location.hash) ?? [];
  if (wo === "einladung" && !angemeldet()) return tauschen(nr, [await einladung(was)]);
  if (wo === "passwort") return tauschen(nr, [neuesPasswort(was)]);
  if (wo === "chef" && was) return tauschen(nr, [await adminTuer(was)].filter(Boolean));
  if (!angemeldet()) return tauschen(nr, [wo === "anmelden" || (wo !== "neu" && (bekannt() || !umgebung.offen)) || !umgebung.offen ? anmeldung() : registrierung()]);
  try {
    ich = await ruf("ich");
    if (ich.startpasswort && !umgebung.adminLink) return tauschen(nr, [ersterStart()]);
    const neu =
      wo === "seite" ? await detail(Number(was), extra ?? "ueberblick")
      : wo === "admin" && ich.admin ? await admin({ bereich: was ?? "ueberblick", person: Number(extra) || null, zeigen, qr, verlauf, suchfeld, zustand })
      : wo === "konto" ? konto()
      : await start();
    const bereich = ["admin", "konto"].includes(wo) ? wo : "";
    await tauschen(nr, [kopfzeile(bereich), ...neu, leiste(bereich)]);
  } catch (e) {
    if (nr !== ansicht || !angemeldet()) return;
    console.error(e);
    tauschen(nr, [kopfzeile(""), h("main.schmal", h("h1", "Das hat nicht geklappt"), h("p", e.message),
      h("div.reihe", h("button.voll", { onclick: () => zeigen() }, "Nochmal versuchen"), h("a.knopf", { href: "#/" }, "Zu deinen Seiten")))]);
  }
}
const sanft = () => document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches;
let vorherigerWeg = null;
async function tauschen(nr, neu) {
  if (nr !== ansicht) return;
  const neuerOrt = vorherigerWeg !== location.hash;
  vorherigerWeg = location.hash;
  const setzen = () => {
    if (nr !== ansicht) return;
    app.replaceChildren(...neu);
    app.querySelector(".reiter [aria-current]")?.scrollIntoView({ inline: "center", block: "nearest" });
    if (neuerOrt) scrollTo(0, 0);
  };
  if (sanft() && neuerOrt) {
    const wechsel = document.startViewTransition(setzen);
    wechsel.ready.catch(() => {}); // übersprungen, wenn schnell weitergeklickt wird
    wechsel.finished.catch(() => {});
    await wechsel.updateCallbackDone;
  } else setzen();
}
const gehe = (weg) => (location.hash === weg ? zeigen() : (location.hash = weg));

const zeichen = () => h("img.zeichen", { src: "/_panel/symbol.svg", alt: "" });

// ---------- Anmelden und Konten ----------
const tor = (titel, text, ...inhalt) => h("main.tor", buehne(), h("div.torkarte", zeichen(), h("h1", titel), text && h("p", text), ...inhalt));

function einrichtung(problem) {
  return tor("Fast fertig", problem,
    h("p.leise", "Bei Cloudflare: Workers & Pages → reinwurf → Settings → Variables and Secrets → ADMIN_PASSWORT als „Secret“ eintragen. Auf einem eigenen Server: die Umgebungsvariable ADMIN_PASSWORT setzen."));
}

const feldName = (extra) => h("label", "Name", h("input", { name: "name", required: true, minLength: 2, maxLength: 30, autocomplete: "username", autocapitalize: "none", spellcheck: false, ...extra }));
const feldNeu = (text = "Passwort") => h("label", text, h("input", { type: "password", name: "passwort", required: true, minLength: 8, maxLength: 200, autocomplete: "new-password" }), h("span.leise", "Mindestens 8 Zeichen"));
const torFormular = (knopf, los, ...felder) => h("form", { onsubmit: aktion((e) => los(Object.fromEntries(new FormData(e.currentTarget)))) }, ...felder, h("button.voll.breit", knopf));

const umschalter = (hier) => umgebung.offen && h("nav.umschalter", { "aria-label": "Konto" },
  [["neu", "Konto anlegen"], ["anmelden", "Anmelden"]].map(([k, t]) => h("a", { href: `#/${k}`, "aria-current": k === hier ? "page" : null }, t)));
const NACHRICHT_ADMIN = "Der Admin kann alle Seiten und die Nachrichten daraus sehen. Dein Passwort sieht er nicht.";

// Der geheime Admin-Link: öffnen und drin sein.
async function adminTuer(code) {
  try {
    await sitzung("adminlink", { code });
  } catch (e) {
    return tor("Hoppla", e.message, h("a.knopf", { href: "#/" }, "Zur Startseite"));
  }
  history.replaceState(null, "", "#/admin"); // der Link soll nicht in der Adresszeile stehen bleiben
  zeigen();
}
function registrierung() {
  return tor("Reinwurf", "Datei rein, Website fertig. Leg dir ein Konto an, mehr brauchst du nicht.", umschalter("neu"),
    torFormular("Konto anlegen", async (f) => {
      await sitzung("registrieren", f);
      gehe("#/");
    }, feldName(), feldNeu()),
    h("p.leise", NACHRICHT_ADMIN));
}
function anmeldung() {
  return tor("Reinwurf", "Datei rein, Website fertig.", umschalter("anmelden"),
    torFormular("Anmelden", async (f) => {
      await sitzung("anmelden", f);
      gehe("#/");
    }, feldName({ autofocus: true }), h("label", "Passwort", h("input", { type: "password", name: "passwort", required: true, autocomplete: "current-password" }))),
    h("p.leise", "Passwort vergessen? Frag den Admin, er kann dir einen neuen Link schicken."));
}
async function einladung(code) {
  try {
    await ruf("registrieren", { method: "POST", daten: { code, nurPruefen: true } });
  } catch (e) {
    return tor("Hoppla", e.message, h("a.knopf", { href: "#/" }, "Zur Anmeldung"));
  }
  return tor("Du bist dabei", "Such dir einen Namen aus und stell deine erste Website online.",
    torFormular("Konto anlegen", async (f) => {
      await sitzung("registrieren", { ...f, code });
      gehe("#/");
    }, feldName({ autofocus: true }), feldNeu()),
    h("p.leise", NACHRICHT_ADMIN),
    h("a", { href: "#/anmelden" }, "Ich habe schon ein Konto"));
}
function neuesPasswort(code) {
  return tor("Neues Passwort", "Danach bist du gleich angemeldet.", torFormular("Speichern", async (f) => {
    await sitzung("zuruecksetzen", { ...f, code });
    gehe("#/");
  }, feldNeu("Neues Passwort")));
}
function ersterStart() {
  return tor("Hallo, Chef", "Leg deinen Namen und dein eigenes Passwort fest. Das Startpasswort gilt danach nicht mehr.",
    torFormular("Los geht’s", async (f) => {
      await sitzung("ich", f, "PATCH");
      await zeigen();
    }, feldName({ value: ich.name }), feldNeu("Dein neues Passwort")));
}

function konto() {
  const anteil = Math.min(100, (ich.belegt / ich.limit) * 100);
  return [h("main", h("h1", ich.name), h("p.leise", ich.admin ? "Admin" : "Dein Konto"),
    h("div.einstellungen",
      block("Speicher", `${groesse(ich.belegt)} von ${groesse(ich.limit)} belegt.`, h("div.fuellung", h("i", { style: `width:${anteil}%` }))),
      block("Passwort ändern", "Du wirst danach auf allen anderen Geräten abgemeldet.",
        torFormular("Passwort ändern", async (f) => {
          await sitzung("ich", f, "PATCH");
          meldung("Passwort geändert");
          await zeigen();
        }, ich.startpasswort ? h("p.leise", "Bisher gilt noch das Startpasswort.") : h("label", "Altes Passwort", h("input", { type: "password", name: "altes", required: true, autocomplete: "current-password" })), feldNeu("Neues Passwort"))),
      block("Abmelden", "Auf diesem Gerät.", h("button", { onclick: () => (abmelden(), gehe("#/")) }, "Abmelden")),
      !ich.admin && block("Konto löschen", "Löscht dein Konto und alle deine Seiten für immer.", h("button.gefahr", { onclick: aktion(async () => {
        if (!(await fragen("Konto löschen?", "Alle deine Seiten gehen sofort offline und sind für immer weg.", "Alles löschen"))) return;
        await ruf("ich", { method: "DELETE" });
        abmelden();
        gehe("#/");
      }) }, "Konto löschen"))))];
}

const wege = () => [["", "#/", "Seiten"], ich.admin && ["admin", "#/admin", "Admin"], ["konto", "#/konto", "Konto"]].filter(Boolean);
const navigation = (hier) => wege().map(([k, href, t]) => h("a", { href, "aria-current": k === hier ? "page" : null }, t));
const kopfzeile = (hier) => h("header.kopf", h("a.marke", { href: "#/" }, zeichen(), "Reinwurf"), h("nav.oben", { "aria-label": "Hauptmenü" }, navigation(hier)));
const leiste = (hier) => h("nav.unten", { "aria-label": "Hauptmenü" }, navigation(hier));

// ---------- Übersicht ----------
async function start() {
  const seiten = await ruf("seiten");
  const liste = h("ul.seiten", seiten.map((s) => karte(s)));
  return [h("main",
    einwurf({ gross: true, los: (dateien) => neueSeite(dateien) }),
    seiten.length > 0 && h("section",
      h("div.zeile", h("h2", "Deine Seiten"), seiten.length > 6 ? suchfeld(liste) : h("span.leise", `${groesse(ich.belegt)} von ${groesse(ich.limit)} belegt`)),
      liste,
      h("button.still", { onclick: aktion(() => allesSichern(seiten)) }, "Alle Seiten als ZIP sichern")))];
}
const suchfeld = (liste) => h("input.suche", { type: "search", placeholder: "Suchen", "aria-label": "Suchen", oninput: (e) => {
  for (const k of liste.children) k.hidden = !k.dataset.name.includes(e.target.value.trim().toLowerCase());
} });

function zustand(s) {
  if (s.sperre) return h("span.zustand.aus", "Gesperrt");
  if (s.pause) return h("span.zustand.aus", "Pausiert");
  if (!s.online) return h("span.zustand.aus", "Abgelaufen");
  return h("span.zustand", s.geschuetzt ? "Online, mit Passwort" : "Online");
}
const kurz = (url) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

const vorschau = (s, extra = {}) => h("iframe", {
  // Ohne getrennte Adressen darf die Vorschau nicht an die Daten des Panels.
  sandbox: umgebung.getrennt ? "allow-scripts allow-same-origin allow-forms" : "allow-scripts allow-forms",
  src: `${s.vorschau}?_vorschau=${s.version}`, loading: "lazy", title: `Vorschau von ${s.name}`, ...extra,
});

// Verkleinert die Vorschau passend zur Kartenbreite.
const masse = new ResizeObserver((l) => {
  for (const e of l) e.target.style.setProperty("--s", e.contentRect.width / 1280);
});

function karte(s) {
  const ziel = `#/seite/${s.id}`;
  const fenster = h("div.fenster", vorschau(s, { tabindex: "-1" }));
  masse.observe(fenster);
  return h("li.karte", { "data-name": s.name },
    h("a.bild", { href: ziel, tabindex: "-1", "aria-hidden": "true" }, fenster),
    h("div.text",
      h("h3", h("a", { href: ziel }, s.name)),
      h("p.leise", zustand(s), h("span", mal(s.woche, "Aufruf", "Aufrufe"), " in 7 Tagen")),
      s.neu > 0 && h("a.neu", { href: `${ziel}/nachrichten` }, mal(s.neu, "neue Nachricht", "neue Nachrichten")),
      h("div.reihe",
        h("a.knopf", { href: s.url, target: "_blank", rel: "noopener noreferrer", "aria-label": `${s.name} öffnen` }, "Öffnen"),
        h("button", { onclick: () => kopieren(s.url), "aria-label": `Link von ${s.name} kopieren` }, "Link kopieren"))));
}

// ---------- Einwurf ----------
let aktuellerEinwurf = null;

function einwurf({ gross, titel = "Wirf’s einfach rein", hinweis = "HTML-Datei, ganzer Ordner oder ZIP. Danach hast du sofort einen Link.", los }) {
  const datei = h("input", { type: "file", multiple: true, hidden: true, onchange: () => nehmen(ausAuswahl(datei.files), datei) });
  const ordner = h("input", { type: "file", hidden: true, webkitdirectory: "", onchange: () => nehmen(ausAuswahl(ordner.files), ordner) });
  ordner.webkitdirectory = true;
  const balken = h("div.balken", { role: "progressbar", "aria-label": "Hochladen", "aria-valuemin": "0", "aria-valuemax": "100", hidden: true }, h("i"));
  const text = h("p.erklaerung", { "aria-live": "polite" }, hinweis);
  const film = buehne();
  const wurzel = h(`section.einwurf${gross ? ".gross" : ""}`, film,
    h("div.inhalt", h(gross ? "h1" : "h2", titel), text, balken,
      h("div.reihe",
        h("button.voll", { type: "button", onclick: () => datei.click() }, "Datei wählen"),
        h("button", { type: "button", onclick: () => ordner.click() }, "Ordner wählen"),
        gross && h("button", { type: "button", onclick: codeEinfuegen }, "Code einfügen"),
        gross && h("button", { type: "button", onclick: vorlageWaehlen }, "Vorlage nehmen"))),
    datei, ordner);
  wurzel.bereit = (an) => (wurzel.classList.toggle("bereit", an), film.sog(an));

  async function nehmen(quelle, feld) {
    if (laeuft) return;
    laeuft = true;
    film.schluck(true);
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
      film.schluck(false);
      for (const b of wurzel.querySelectorAll("button")) b.disabled = false;
      balken.hidden = true;
      text.textContent = hinweis;
    }
  }
  wurzel.nehmen = nehmen;
  aktuellerEinwurf = wurzel;
  return wurzel;
}

// Man darf überall auf der Seite loslassen, nicht nur im schwarzen Feld.
let tiefe = 0;
const mitDateien = (e) => e.dataTransfer?.types.includes("Files");
const ziel = () => (aktuellerEinwurf?.isConnected && !document.querySelector("dialog[open]") ? aktuellerEinwurf : null);
addEventListener("dragenter", (e) => mitDateien(e) && ++tiefe && ziel()?.bereit(true));
addEventListener("dragleave", (e) => mitDateien(e) && --tiefe <= 0 && ziel()?.bereit(false));
addEventListener("dragover", (e) => mitDateien(e) && e.preventDefault());
addEventListener("drop", (e) => {
  if (!mitDateien(e)) return;
  e.preventDefault();
  tiefe = 0;
  const z = ziel();
  z?.bereit(false);
  if (z) z.nehmen(ausAblage(e.dataTransfer));
  else if (angemeldet()) meldung("Zum Reinwerfen bitte auf „Überblick“ oder die Startseite gehen.");
});

async function neueSeite({ dateien, name }, notiz = "Erste Version") {
  const s = await ruf("seiten", { method: "POST", daten: { name, dateien, notiz } });
  fertigDialog(s);
  gehe(`#/seite/${s.id}`);
}
const alsDatei = (html) => [{ pfad: "index.html", blob: new Blob([html], { type: "text/html" }) }];

function fertigDialog(s, feiern = true) {
  const d = dialog("Du bist online!",
    h("p", h("a.gross", { href: s.url, target: "_blank", rel: "noopener noreferrer" }, kurz(s.url))),
    h("div.reihe", h("button.voll", { onclick: () => kopieren(s.url) }, "Link kopieren"), teilenKnopf(s)),
    qr(s.url),
    h("form", { onsubmit: aktion(async () => {
      const neu = await ruf(`seiten/${s.id}`, { method: "PATCH", daten: { name: feld.value.trim().toLowerCase() } });
      d.close();
      await zeigen();
      fertigDialog(neu, false);
    }) }, h("label", "Anderer Name im Link?", h("div.reihe.eng", namensfeld(s.name), h("button", "Ändern")))));
  const feld = d.querySelector("input[name=name]");
  if (feiern) konfetti(d);
}
const namensfeld = (wert) => h("input", {
  name: "name", value: wert, required: true, pattern: "[a-z0-9]([a-z0-9\\-]*[a-z0-9])?", maxLength: 50, autocapitalize: "none", spellcheck: false,
  title: "Kleinbuchstaben, Zahlen und Bindestriche",
});

const teilenKnopf = (s) => navigator.share && h("button", { onclick: () => teilen(s.url, s.name) }, "Teilen");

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
  const fremd = s.besitzer.id !== ich.id;
  return [
    h("main",
      h("a.zurueck", { href: fremd ? "#/admin/seiten" : "#/" }, fremd ? "← Seiten von allen" : "← Deine Seiten"),
      fremd && h("p.hinweis", "Diese Seite gehört ", h("b", s.besitzer.name), ". Du siehst sie als Admin."),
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
      s.domain && s.vorschau !== s.url && h("p.leise", "Die Vorschau zeigt die Seite unter ihrer Grundadresse ", h("a", { href: s.vorschau, target: "_blank", rel: "noopener noreferrer" }, kurz(s.vorschau)), ".")),
    h("div",
      einwurf({ titel: "Neue Version reinwerfen", hinweis: "Ersetzt den jetzigen Stand. Der Link bleibt gleich.", los: ({ dateien }) => neueVersion(s, dateien, "Neu hochgeladen") }),
      besucher(s),
      h("button", { onclick: aktion(async () => speichernUnter(zipSchreiben(await holen(s.dateiliste)), `${s.name}.zip`)) }, "Seite als ZIP herunterladen")));
}

function besucher({ statistik }) {
  const { beliebt } = statistik;
  return h("section.besucher", verlauf(statistik),
    beliebt.length > 1 && h("table", h("caption", "Beliebteste Unterseiten"), h("tbody", beliebt.map((b) => h("tr", h("td", b.pfad), h("td", zahl(b.anzahl)))))));
}
function verlauf({ verlauf: tage, gesamt }, [eins, viele] = ["Aufruf", "Aufrufe"]) {
  const max = Math.max(1, ...tage.map((t) => t.anzahl));
  const monat = tage.reduce((n, t) => n + t.anzahl, 0);
  const tagText = (t) => new Date(`${t}T12:00:00`).toLocaleDateString("de-DE", { day: "numeric", month: "short" });
  const ansage = h("p.leise", `${zahl(gesamt)} insgesamt`);
  return h("div",
    h("h2", mal(monat, eins, viele), " in 30 Tagen"), ansage,
    h("div.verlauf", { role: "img", "aria-label": `${viele} pro Tag, höchster Wert ${max}` }, tage.map((t) => {
      const zeigenTag = () => (ansage.textContent = `${tagText(t.tag)}: ${mal(t.anzahl, eins, viele)}`);
      return h("span", { onpointerenter: zeigenTag, onpointerdown: zeigenTag }, h("i", { style: `height:${(t.anzahl / max) * 100}%` }));
    })),
    h("div.zeile.leise", h("span", tagText(tage[0].tag)), h("span", "heute")));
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
    h("pre", beispiel), h("button", { onclick: () => kopieren(beispiel, "Code kopiert") }, "Code kopieren"),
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

const block = (titel, text, ...inhalt) => h("section.einstellung", h("div", h("h2", titel), h("p.leise", text)), h("div", ...inhalt));

function einstellungen(s) {
  const aendern = async (daten, text = "Gespeichert") => {
    await ruf(`seiten/${s.id}`, { method: "PATCH", daten });
    meldung(text);
    await zeigen();
  };
  const formular = (daten, ...inhalt) => h("form", { onsubmit: aktion((e) => aendern(daten(new FormData(e.currentTarget)))) }, ...inhalt);
  const morgen = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  // Ablauf gilt bis zum Ende des gewählten Tages in deiner Zeitzone.
  const ablaufTag = s.ablauf ? new Date(s.ablauf).toLocaleDateString("sv-SE") : "";

  return h("div.einstellungen",
    ich.admin && s.besitzer.id !== ich.id && block("Sperren", s.sperre ? "Gesperrt. Der Besitzer kann sie nicht selbst wieder online nehmen." : "Nimmt die Seite offline. Der Besitzer kann das nicht rückgängig machen.",
      h("button.gefahr", { onclick: aktion(() => aendern({ sperre: !s.sperre }, s.sperre ? "Sperre aufgehoben" : "Seite gesperrt")) }, s.sperre ? "Sperre aufheben" : "Seite sperren")),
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
    ich.admin && block("Eigene Domain", "Zum Beispiel meine-seite.de. Die Domain musst du besitzen und auf Reinwurf zeigen lassen. Wie das geht, steht in der Anleitung (LIESMICH.md).",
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
} catch (e) {
  console.error(e);
  app.replaceChildren(h("main.schmal", h("h1", "Keine Verbindung"), h("p", "Der Server antwortet nicht."),
    h("button.voll", { onclick: () => location.reload() }, "Nochmal versuchen")));
}
