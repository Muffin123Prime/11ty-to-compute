"use strict";
// Oberfläche deiner KI. Alles läuft lokal, es wird nichts aus dem Internet geladen.

const $ = (s, el = document) => el.querySelector(s);
const zahl = (n, st = 0) => Number(n || 0).toLocaleString("de-DE", { maximumFractionDigits: st, minimumFractionDigits: st });
function tokens(n) {
  n = n || 0;
  if (n >= 1e9) return zahl(n / 1e9, 2) + " Mrd.";
  if (n >= 1e6) return zahl(n / 1e6, n >= 1e8 ? 0 : 1) + " Mio.";
  if (n >= 1e3) return zahl(n / 1e3, 0) + " Tsd.";
  return zahl(n);
}
function dauer(s) {
  if (!isFinite(s) || s <= 0) return "";
  if (s < 90) return "noch etwa " + Math.round(s) + " Sekunden";
  if (s < 5400) return "noch etwa " + Math.round(s / 60) + " Minuten";
  if (s < 172800) return "noch etwa " + zahl(s / 3600, 1) + " Stunden";
  return "noch etwa " + zahl(s / 86400, 1) + " Tage";
}
function el(tag, attrs = {}, ...kinder) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kinder.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
}
function icon(name) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const u = document.createElementNS("http://www.w3.org/2000/svg", "use");
  u.setAttribute("href", "#i-" + name); s.append(u); return s;
}
function meldung(text, ms = 3500) {
  const m = $("#meldung");
  m.textContent = text; m.hidden = false;
  clearTimeout(meldung.t); meldung.t = setTimeout(() => (m.hidden = true), ms);
}
async function api(pfad, daten) {
  const r = await fetch(pfad, daten === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(daten) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.fehler || ("Fehler " + r.status));
  return j;
}

// ------------------------------------------------------------------ Status (alle 3 Sekunden)
let S = null;
async function aktualisieren() {
  try { S = await api("/api/status"); } catch { return; }
  aussehenAnwenden(S.anpassungen);
  lernleisteZeigen();
  if (!$("#wissen").hidden) wissenZeigen();
  if (!$("#einst").hidden) einstellungenZeigen();
}
setInterval(() => { if (!document.hidden) aktualisieren(); }, 3000);
// Lebenszeichen, auch wenn das Fenster minimiert ist: solange es kommt, bleibt die App an.
setInterval(() => { fetch("/ich_bin_meine_ki", { cache: "no-store" }).catch(() => {}); }, 15000);

// ------------------------------------------------------------------ Aussehen (änderbar durch dich und die KI)
const FARBEN = { blau: "#257de0", "grün": "#0a9a3c", rot: "#dc3c3d", lila: "#6a4ce2", orange: "#f47230",
                 pink: "#e24d8b", "türkis": "#00a888", gelb: "#d28e05", grau: "#666666" };
let aussehenSchluessel = "";
function aussehenAnwenden(a) {
  if (!a) return;
  const schluessel = JSON.stringify(a);
  if (schluessel === aussehenSchluessel) return;
  aussehenSchluessel = schluessel;
  const wurzel = document.documentElement;
  wurzel.dataset.modus = a.modus || "automatisch";
  wurzel.style.setProperty("--akzent", a.farbe || "#257de0");
  wurzel.style.setProperty("--schrift", a.schrift || 1);
  $("#titel").textContent = a.titel || "Meine KI";
  document.title = a.titel || "Meine KI";
  $("#eigene-knoepfe").replaceChildren(...(a.knoepfe || []).map(k =>
    el("button", { text: k.text, title: k.nachricht, onclick: () => senden(k.nachricht) })));
  if (!aktuell?.zuege.length) chatZeigen();
}
async function anpassen(befehl) {
  try { const r = await api("/api/anpassung", { befehl }); meldung(r.meldung); }
  catch (e) { meldung(e.message); }
  aktualisieren();
}

// ------------------------------------------------------------------ "Jetzt lernen"
const GEWICHT = [0.05, 0.6, 0.05, 0.3];   // Anteil der vier Lern-Schritte an der Gesamtzeit
let hochladenStand = null;
function lernleisteZeigen() {
  const leiste = $("#lernleiste");
  const L = S.lernen || {}, t = S.training || {}, hatModell = !!(S.modelle["chat.pt"] || S.modelle["basis.pt"]);
  leiste.className = "lernleiste";
  leiste.replaceChildren();

  if (hochladenStand) {
    leiste.append(el("div", { class: "text" }, el("b", { text: "Dateien werden hinzugefügt …" }),
      el("div", { class: "unterzeile", text: hochladenStand.text }),
      el("div", { class: "balken" }, el("div", { style: `width:${100 * hochladenStand.anteil}%` }))));
    return;
  }
  if (L.aktiv) {
    const phase = L.phase || 0;
    let innen = 0, rest = "";
    if ((phase === 1 || phase === 3) && t.laeuft) {
      innen = (t.schritt - t.von) / Math.max(1, t.gesamt - t.von);
      rest = dauer(t.rest_s);
    }
    const gesamt = GEWICHT.slice(0, phase).reduce((a, b) => a + b, 0) + GEWICHT[phase] * innen;
    leiste.append(el("div", { class: "text" },
      el("b", { text: `Sie lernt gerade … ${zahl(100 * gesamt)} %` }),
      el("div", { class: "unterzeile", text: `Schritt ${phase + 1} von 4: ${(L.phasen || [])[phase] || ""}${rest ? " · " + rest : ""}` }),
      el("div", { class: "balken" }, el("div", { style: `width:${100 * gesamt}%` }))),
      el("button", { class: "lern-knopf zweit", onclick: stoppen }, icon("stopp"), "Anhalten"));
    return;
  }
  if (S.ungelernt) {
    leiste.append(el("div", { class: "text" },
      el("b", { text: hatModell ? "Neues Material wartet" : "Bereit zum ersten Lernen" }),
      el("div", { class: "unterzeile", text: `${zahl(S.dateien_gesamt)} Dateien als Lernmaterial` +
        (hatModell ? "" : " · Das erste Mal dauert am längsten.") })),
      el("button", { class: "lern-knopf", onclick: jetztLernen }, icon("funken"), "Jetzt lernen"));
    return;
  }
  if (L.fehler && L.text) {
    leiste.append(el("div", { class: "text" }, el("b", { text: "Das Lernen hat nicht geklappt" }),
      el("div", { class: "unterzeile", text: L.text })),
      el("button", { class: "lern-knopf", onclick: jetztLernen }, "Nochmal versuchen"));
    return;
  }
  if (!S.dateien_gesamt) {
    leiste.classList.add("ruhig");
    leiste.append(el("div", { class: "text" }, el("b", { text: "Gib ihr etwas zum Lernen" }),
      el("div", { class: "unterzeile", text: "Klicke auf die Büroklammer oder ziehe Dateien hier ins Fenster." })),
      el("button", { class: "lern-knopf zweit", onclick: () => $("#datei-wahl").click() }, icon("klammer"), "Dateien wählen"));
    return;
  }
  if (L.text === "Gestoppt.") {
    leiste.append(el("div", { class: "text" }, el("b", { text: "Lernen angehalten" }),
      el("div", { class: "unterzeile", text: "Beim nächsten Mal geht es dort weiter, wo sie aufgehört hat." })),
      el("button", { class: "lern-knopf", onclick: jetztLernen }, icon("funken"), "Weiterlernen"));
    return;
  }
  if (S.gemerkt_neu > 0 && hatModell) {
    leiste.append(el("div", { class: "text" }, el("b", { text: `${S.gemerkt_neu} gemerkte Antwort${S.gemerkt_neu === 1 ? "" : "en"}` }),
      el("div", { class: "unterzeile", text: "Damit sie es sich wirklich merkt, einmal lernen lassen." })),
      el("button", { class: "lern-knopf", onclick: jetztLernen }, icon("funken"), "Jetzt lernen"));
  }
  // sonst: alles gelernt, Leiste bleibt leer
}
async function jetztLernen() {
  try { await api("/api/aufgabe", { art: "lernen", optionen: {} }); meldung("Sie fängt an zu lernen. Du kannst nebenbei weiterchatten."); }
  catch (e) { meldung(e.message); }
  aktualisieren();
}
async function stoppen() {
  try { meldung((await api("/api/stopp", {})).meldung); } catch (e) { meldung(e.message); }
  aktualisieren();
}

// ------------------------------------------------------------------ Dateien hinzufügen (Büroklammer, Ziehen & Ablegen)
const STUECK = 8 * 1024 * 1024;
async function hochladen(dateien) {
  dateien = dateien.filter(d => d.size > 0);
  if (!dateien.length) return;
  const gesamt = dateien.reduce((s, d) => s + d.size, 0);
  let fertig = 0;
  hochladenStand = { anteil: 0, text: "" };
  try {
    for (const [i, d] of dateien.entries()) {
      const name = d.relPfad || d.webkitRelativePath || d.name;
      for (let v = 0; v < d.size; v += STUECK) {
        const teil = d.slice(v, v + STUECK), letzt = v + STUECK >= d.size;
        const r = await fetch(`/api/hochladen?name=${encodeURIComponent(name)}&versatz=${v}&fertig=${letzt ? 1 : 0}`, { method: "PUT", body: teil });
        if (!r.ok) throw new Error("Fehler beim Hinzufügen von " + name);
        fertig += teil.size;
        hochladenStand = { anteil: fertig / gesamt, text: `${i + 1} von ${dateien.length} · ${zahl(fertig / 1e6, 1)} von ${zahl(gesamt / 1e6, 1)} MB` };
        lernleisteZeigen();
      }
    }
    meldung(dateien.length === 1 ? "Datei hinzugefügt." : `${dateien.length} Dateien hinzugefügt.`);
  } catch (e) { meldung(e.message); }
  hochladenStand = null;
  setTimeout(aktualisieren, 800);
}
async function eintraegeLesen(eintrag, pfad = "") {
  if (eintrag.isFile) return [await new Promise(ok => eintrag.file(f => { f.relPfad = pfad + f.name; ok(f); }))];
  const leser = eintrag.createReader(), alle = [];
  for (;;) { const teil = await new Promise(ok => leser.readEntries(ok)); if (!teil.length) break; alle.push(...teil); }
  return (await Promise.all(alle.map(e => eintraegeLesen(e, pfad + eintrag.name + "/")))).flat();
}
$("#anhaengen").addEventListener("click", () => $("#datei-wahl").click());
$("#datei-wahl").addEventListener("change", e => { hochladen([...e.target.files]); e.target.value = ""; });
let ziehZaehler = 0;
document.addEventListener("dragenter", e => { if (e.dataTransfer?.types.includes("Files")) { ziehZaehler++; $("#ablage-hinweis").hidden = false; } });
document.addEventListener("dragleave", () => { if (--ziehZaehler <= 0) { ziehZaehler = 0; $("#ablage-hinweis").hidden = true; } });
document.addEventListener("dragover", e => e.preventDefault());
document.addEventListener("drop", async e => {
  e.preventDefault(); ziehZaehler = 0; $("#ablage-hinweis").hidden = true;
  const eintraege = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  hochladen(eintraege.length ? (await Promise.all(eintraege.map(x => eintraegeLesen(x)))).flat() : [...e.dataTransfer.files]);
});

// ------------------------------------------------------------------ Chat
// Chats liegen auf dem PC (arbeit/chats.json), damit sie im App-Fenster, im Browser und in Sicherungen gleich sind.
const SPEICHER = "meine_ki_gespraeche";   // alter Speicherort im Browser (wird einmal übernommen)
let gespraeche = [];
let aktuell = null, laeuftChat = null;

function speichern() {
  clearTimeout(speichern.t);
  speichern.t = setTimeout(() => api("/api/chats", { chats: gespraeche.slice(0, 500) }).catch(() => {}), 400);
}
async function chatsLaden() {
  try {
    const r = await api("/api/chats");
    if (Array.isArray(r.chats)) gespraeche = r.chats;
    else {   // erstes Mal: Chats aus dem Browser übernehmen
      gespraeche = JSON.parse(localStorage.getItem(SPEICHER) || "[]");
      if (gespraeche.length) speichern();
    }
  } catch { gespraeche = JSON.parse(localStorage.getItem(SPEICHER) || "[]"); }
}
function neuesGespraech() {
  if (aktuell && !aktuell.zuege.length) { chatZeigen(); $("#text").focus(); return; }
  aktuell = { id: Date.now(), titel: "Neuer Chat", zuege: [], zeit: Date.now() };
  gespraeche.unshift(aktuell); speichern(); chatZeigen(); $("#text").focus();
}
function inhaltDarstellen(ziel, text) {
  // ```Code``` als Block anzeigen, Rest als Text (alles sicher über textContent)
  ziel.replaceChildren();
  text.split(/```/).forEach((teil, i) => {
    if (i % 2) ziel.append(el("pre", { text: teil.replace(/^[\w+-]*\n/, "").replace(/\n$/, "") }));
    else if (teil) ziel.append(document.createTextNode(i ? teil.replace(/^\n+/, "") : teil));
  });
}
const WERKZEUG_TEXT = { oberflaeche: "ändert die App", rechnen: "rechnet", uhrzeit: "schaut auf die Uhr" };
function werkzeugChip(name, eingabe) {
  return el("div", { class: "werkzeug", title: eingabe || "" }, icon("funken"), WERKZEUG_TEXT[name] || ("benutzt " + name));
}
function kiNachricht(koerperInhalt, index) {
  const koerper = el("div", { class: "koerper" }, koerperInhalt);
  if (index != null) {
    koerper.append(el("div", { class: "aktionen" },
      el("button", { class: "mini", text: "Gut so, merken", onclick: () => merken(index) }),
      el("button", { class: "mini", text: "Korrigieren", title: "Schreib, wie die Antwort richtig wäre. Sie lernt es beim nächsten Lernen.",
        onclick: () => korrigieren(koerper, index) })));
  }
  return el("div", { class: "nachricht ki" }, el("span", { class: "logo", "aria-hidden": "true" }), koerper);
}
function chatZeigen() {
  $("#chat-liste").replaceChildren(...gespraeche.filter(g => g.zuege.length || g === aktuell).map(g =>
    el("li", { class: g === aktuell ? "aktiv" : "", onclick: () => { aktuell = g; chatZeigen(); $("#leiste").classList.remove("offen"); } },
      el("span", { text: g.titel }),
      el("button", { title: "Löschen", "aria-label": "Chat löschen", onclick: e => {
        e.stopPropagation(); gespraeche = gespraeche.filter(x => x !== g); speichern();
        if (aktuell === g) aktuell = gespraeche[0] || null;
        if (!aktuell) neuesGespraech(); else chatZeigen(); } }, icon("x")))));
  const box = $("#nachrichten");
  box.replaceChildren();
  if (!aktuell.zuege.length) {
    const hatModell = S && (S.modelle["chat.pt"] || S.modelle["basis.pt"]);
    box.append(el("div", { class: "willkommen" }, el("div", { class: "logo", "aria-hidden": "true" }),
      el("h1", { text: S?.anpassungen?.titel && S.anpassungen.titel !== "Meine KI" ? `Hallo, hier ist ${S.anpassungen.titel}` : "Hallo!" }),
      el("p", { class: "leise", text: hatModell || !S ? "Schreib mir etwas. Ich weiß nur, was du mir beigebracht hast."
        : "Ich habe noch nichts gelernt. Gib mir Dateien (Büroklammer unten) und klicke auf „Jetzt lernen“." })));
  }
  let ki = null;   // Werkzeug-Schritte und Antwort einer Runde in eine Nachricht packen
  aktuell.zuege.forEach(([rolle, text], i) => {
    if (rolle === "nutzer") { ki = null; box.append(el("div", { class: "nachricht nutzer", text })); return; }
    if (!ki) { ki = el("div"); box.append(kiNachricht(ki, null)); }
    if (rolle === "werkzeug") { const [name, ...rest] = text.split("\n"); ki.append(werkzeugChip(name, rest.join(" "))); }
    if (rolle === "ki") {
      const inhalt = el("div", { class: "inhalt" }); inhaltDarstellen(inhalt, text); ki.append(inhalt);
      const nachricht = ki.closest(".nachricht");
      nachricht.replaceWith(kiNachricht(ki, i));
    }
  });
  const v = $("#verlauf"); v.scrollTop = v.scrollHeight;
}
async function senden(text) {
  if (laeuftChat) { laeuftChat.abort(); return; }
  if (!text.trim()) return;
  aktuell.zuege.push(["nutzer", text]);
  if (aktuell.titel === "Neuer Chat" || aktuell.titel === "Neues Gespräch") aktuell.titel = text.slice(0, 40);
  speichern(); chatZeigen();
  const box = $("#nachrichten"), v = $("#verlauf");
  const sammel = el("div"), inhalt = el("div", { class: "inhalt tippt" });
  sammel.append(inhalt);
  box.append(kiNachricht(sammel, null));
  v.scrollTop = v.scrollHeight;
  let antwort = "";
  const neue = [];
  laeuftChat = new AbortController();
  $("#senden").replaceChildren(icon("stopp")); $("#senden").setAttribute("aria-label", "Stopp");
  try {
    const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, signal: laeuftChat.signal,
      body: JSON.stringify({ verlauf: aktuell.zuege, text, temperatur: +$("#temperatur").value, laenge: +$("#laenge").value }) });
    const leser = r.body.getReader(), dec = new TextDecoder();
    let puffer = "";
    for (;;) {
      const { done, value } = await leser.read();
      if (done) break;
      puffer += dec.decode(value, { stream: true });
      let nl;
      while ((nl = puffer.indexOf("\n")) >= 0) {
        const ev = JSON.parse(puffer.slice(0, nl)); puffer = puffer.slice(nl + 1);
        if (ev.art === "text") { antwort += ev.text; inhaltDarstellen(inhalt, antwort); }
        if (ev.art === "frage") inhalt.before(rueckfrage(ev));
        if (ev.art === "werkzeug") {
          inhalt.before(werkzeugChip(ev.name, ev.eingabe));
          if (ev.name === "oberflaeche") aktualisieren();   // die KI hat ihre App geändert: sofort zeigen
        }
        if (ev.art === "fertig" && ev.neue_zuege) neue.push(...ev.neue_zuege);
        v.scrollTop = v.scrollHeight;
      }
    }
  } catch (e) { if (e.name !== "AbortError") antwort += "\n[Fehler: " + e.message + "]"; }
  laeuftChat = null;
  $("#senden").replaceChildren(icon("pfeil")); $("#senden").setAttribute("aria-label", "Senden");
  if (neue.length) aktuell.zuege.push(...neue);
  else aktuell.zuege.push(["ki", antwort.trim()]);
  aktuell.zeit = Date.now(); speichern(); chatZeigen();
}
function rueckfrage(ev) {
  // Ein Werkzeug will etwas an deinem PC tun: erst fragen
  const knoepfe = el("div", { class: "zeile" });
  const antwort = async ja => { await api("/api/erlauben", { id: ev.id, ja }); knoepfe.replaceChildren(el("span", { class: "leise", text: ja ? "Erlaubt" : "Abgelehnt" })); };
  knoepfe.append(el("button", { class: "mini akzent", text: "Erlauben", onclick: () => antwort(true) }),
    el("button", { class: "mini", text: "Ablehnen", onclick: () => antwort(false) }));
  return el("div", { class: "frage-karte" }, el("b", { text: `Sie möchte „${ev.name}“ benutzen` }),
    ev.eingabe ? el("pre", { class: "leise", text: ev.eingabe }) : null, knoepfe);
}
function korrigieren(koerper, index) {
  const feld = el("textarea");
  feld.value = aktuell.zuege[index][1];
  koerper.replaceChildren(el("p", { class: "leise", text: "So hätte die Antwort lauten sollen:" }), feld,
    el("div", { class: "zeile" },
      el("button", { class: "mini akzent", text: "Merken", onclick: () => { aktuell.zuege[index][1] = feld.value; speichern(); merken(index); chatZeigen(); } }),
      el("button", { class: "mini", text: "Abbrechen", onclick: chatZeigen })));
  feld.focus();
}
async function merken(index) {
  try { const r = await api("/api/merken", { zuege: aktuell.zuege.slice(0, index + 1) }); meldung(r.meldung || r.fehler); }
  catch (e) { meldung(e.message); }
}
const textfeld = $("#text");
function feldHoehe() { textfeld.style.height = "auto"; textfeld.style.height = Math.min(220, textfeld.scrollHeight) + "px"; }
textfeld.addEventListener("input", feldHoehe);
textfeld.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#eingabe").requestSubmit(); } });
$("#eingabe").addEventListener("submit", e => { e.preventDefault(); const t = textfeld.value; if (!laeuftChat) { textfeld.value = ""; feldHoehe(); } senden(t); });
$("#neuer-chat").addEventListener("click", neuesGespraech);
$("#menue").addEventListener("click", () => $("#leiste").classList.toggle("offen"));

// ------------------------------------------------------------------ Tafeln öffnen/schließen
function tafel(id) {
  for (const t of ["wissen", "einst"]) $("#" + t).hidden = t !== id;
  $("#abdunkeln").hidden = !id;
  $("#leiste").classList.remove("offen");
  if (id === "wissen") { wissenSchluessel = null; wissenZeigen(); }
  if (id === "einst") { kurveZeit = 0; einstellungenZeigen(); }
}
$("#wissen-auf").addEventListener("click", () => tafel("wissen"));
$("#einst-auf").addEventListener("click", () => tafel("einst"));
$("#abdunkeln").addEventListener("click", () => tafel(null));
document.querySelectorAll("[data-zu]").forEach(b => b.addEventListener("click", () => tafel(null)));
document.addEventListener("keydown", e => { if (e.key === "Escape") tafel(null); });

// ------------------------------------------------------------------ Diagramm (Linien)
// Reihen: [{name, farbe (CSS-Variable), punkte: [[x, y], ...]}]
function schoeneSchritte(min, max, anzahl = 5) {
  const spanne = max - min || 1, roh = spanne / anzahl, p = Math.pow(10, Math.floor(Math.log10(roh)));
  const s = [1, 2, 2.5, 5, 10].map(f => f * p).find(f => f >= roh);
  const werte = [];
  for (let v = Math.ceil(min / s) * s; v <= max + 1e-9; v += s) werte.push(+v.toFixed(10));
  return werte;
}
function linienDiagramm(ziel, reihen, opt = {}) {
  ziel.replaceChildren();
  reihen = reihen.filter(r => r.punkte.length);
  if (!reihen.length) { ziel.append(el("p", { class: "leise", text: opt.leer || "Noch keine Daten." })); return; }
  const B = Math.max(320, ziel.clientWidth), H = opt.hoehe || 220, R = { o: 12, r: 120, u: 28, l: 44 };
  const alle = reihen.flatMap(r => r.punkte);
  const xmin = Math.min(...alle.map(p => p[0])), xmax = Math.max(...alle.map(p => p[0]));
  let ymin = opt.ymin ?? Math.min(...alle.map(p => p[1])), ymax = opt.ymax ?? Math.max(...alle.map(p => p[1]));
  if (opt.ymin == null) ymin = Math.max(0, ymin - (ymax - ymin) * 0.08);
  if (ymax === ymin) ymax = ymin + 1;
  const X = x => R.l + (xmax === xmin ? 0.5 : (x - xmin) / (xmax - xmin)) * (B - R.l - R.r);
  const Y = y => R.o + (1 - (y - ymin) / (ymax - ymin)) * (H - R.o - R.u);
  const ns = "http://www.w3.org/2000/svg";
  const s = (tag, a = {}) => { const e = document.createElementNS(ns, tag); for (const k in a) e.setAttribute(k, a[k]); return e; };
  if (reihen.length >= 2) ziel.append(el("div", { class: "legende" }, reihen.map(r => el("span", {}, el("i", { style: `background:var(${r.farbe})` }), r.name))));
  const svg = s("svg", { viewBox: `0 0 ${B} ${H}`, height: H, role: "img", "aria-label": opt.titel || "Diagramm" });
  const raster = s("g", { class: "raster" }), achse = s("g", { class: "achse" });
  for (const v of schoeneSchritte(ymin, ymax)) {
    raster.append(s("line", { x1: R.l, x2: B - R.r, y1: Y(v), y2: Y(v) }));
    const t = s("text", { x: R.l - 6, y: Y(v) + 4, "text-anchor": "end" }); t.textContent = (opt.yFormat || zahl)(v); achse.append(t);
  }
  for (const v of schoeneSchritte(xmin, xmax, 5)) {
    const t = s("text", { x: X(v), y: H - 8, "text-anchor": "middle" }); t.textContent = (opt.xFormat || zahl)(v); achse.append(t);
  }
  svg.append(raster, achse);
  const enden = [];
  for (const r of reihen) {
    svg.append(s("path", { class: "linie", stroke: `var(${r.farbe})`,
      d: r.punkte.map((p, i) => (i ? "L" : "M") + X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1)).join("") }));
    const letzt = r.punkte[r.punkte.length - 1];
    enden.push({ r, y: Y(letzt[1]), x: X(letzt[0]), wert: letzt[1] });
  }
  if (reihen.length <= 4) {   // Beschriftung am Linienende, ohne Überlappung
    enden.sort((a, b) => a.y - b.y);
    for (let i = 1; i < enden.length; i++) if (enden[i].y - enden[i - 1].y < 14) enden[i].y = enden[i - 1].y + 14;
    for (const e of enden) {
      const t = s("text", { class: "beschriftung", x: e.x + 8, y: e.y + 4 });
      const name = e.r.name.length > 12 ? e.r.name.slice(0, 11) + "…" : e.r.name;
      t.textContent = `${name} ${(opt.yFormat || zahl)(e.wert)}`; svg.append(t);
    }
  }
  const kreuz = s("line", { class: "kreuz", y1: R.o, y2: H - R.u, visibility: "hidden" });
  const punkte = reihen.map(r => s("circle", { r: 4, fill: `var(${r.farbe})`, stroke: "var(--flaeche)", "stroke-width": 2, visibility: "hidden" }));
  const flaeche = s("rect", { x: R.l, y: R.o, width: B - R.l - R.r, height: H - R.o - R.u, fill: "transparent" });
  svg.append(kreuz, ...punkte, flaeche);
  const tip = $("#tooltip");
  flaeche.addEventListener("mousemove", ev => {
    const box = svg.getBoundingClientRect(), mx = (ev.clientX - box.left) * B / box.width;
    const xw = xmin + (mx - R.l) / (B - R.l - R.r) * (xmax - xmin);
    kreuz.setAttribute("visibility", "visible"); kreuz.setAttribute("x1", mx); kreuz.setAttribute("x2", mx);
    const zeilen = [];
    reihen.forEach((r, i) => {
      let best = r.punkte[0];
      for (const p of r.punkte) if (Math.abs(p[0] - xw) < Math.abs(best[0] - xw)) best = p;
      punkte[i].setAttribute("visibility", "visible"); punkte[i].setAttribute("cx", X(best[0])); punkte[i].setAttribute("cy", Y(best[1]));
      zeilen.push(el("div", {}, el("i", { style: `background:var(${r.farbe})` }), `${r.name}: ${(opt.yFormat || zahl)(best[1])}`));
    });
    tip.replaceChildren(el("div", { class: "t-kopf", text: (opt.xName || "") + " " + (opt.xFormat || zahl)(xw) }), ...zeilen);
    tip.hidden = false; tip.style.left = ev.clientX + 14 + "px"; tip.style.top = ev.clientY + 14 + "px";
  });
  flaeche.addEventListener("mouseleave", () => { tip.hidden = true; kreuz.setAttribute("visibility", "hidden"); punkte.forEach(p => p.setAttribute("visibility", "hidden")); });
  ziel.append(svg);
}

// ------------------------------------------------------------------ Was sie weiß
function kachel(titel, wert) { return el("div", { class: "kachel" }, el("div", { class: "t", text: titel }), el("div", { class: "w", text: wert })); }
let wissenSchluessel = null;
async function wissenZeigen() {
  if (!S) return;
  const meta = S.meta || {}, basis = S.modelle["basis.pt"], chat = S.modelle["chat.pt"];
  const messung = S.letzte_messung, bereiche = meta.bereiche || {};
  const gemessen = Object.entries(messung?.bereiche || {});
  // Gesamtstand: Durchschnitt der Bereiche, gewichtet nach Materialmenge
  let summe = 0, gewicht = 0;
  for (const [b, m] of gemessen) { const g = bereiche[b]?.tokens || 1; summe += m.prozent * g; gewicht += g; }
  const gesamt = gewicht ? Math.round(summe / gewicht) : null;
  $("#w-stand").textContent = gesamt == null ? "–" : gesamt + " %";
  $("#w-stand-text").textContent = gesamt == null ? (basis ? "Wird beim nächsten Lernen gemessen." : "Sie hat noch nichts gelernt.")
    : gesamt < 20 ? "Sie fängt gerade erst an." : gesamt < 40 ? "Sie erkennt erste Muster." : gesamt < 60 ? "Sie versteht schon einiges."
    : gesamt < 80 ? "Sie kennt sich gut aus." : "Sie kennt dein Material sehr gut.";
  $("#w-kacheln").replaceChildren(
    kachel("Gehirn", basis ? tokens(basis.parameter) + " Parameter" : "–"),
    kachel("Gelesen", basis ? tokens(basis.tokens_gesehen) + " Wörter" : "–"),
    kachel("Lernmaterial", meta.dateien ? zahl(meta.dateien) + " Dateien" : "–"));
  $("#w-tipps").replaceChildren(...(S.empfehlungen.length ? S.empfehlungen : [["info", chat ? "Nichts Dringendes. Mehr Material macht sie immer besser." : "Gib ihr Dateien und klicke auf „Jetzt lernen“."]])
    .map(([w, t]) => el("li", {}, el("span", { class: "marke-stufe " + w, text: { wichtig: "Wichtig", hinweis: "Tipp", info: "Info" }[w] }), el("span", { text: t }))));
  const namen = Object.keys(bereiche);
  $("#w-bereiche").replaceChildren(...(namen.length ? namen.map(b => {
    const m = messung?.bereiche?.[b];
    return el("div", { class: "bereich" },
      el("div", {}, b, el("span", { class: "unter", text: (m ? m.stufe + " · " : "") + tokens(bereiche[b].tokens) + " Wörter Material" })),
      el("div", { class: "balken" }, el("div", { style: `width:${m ? m.prozent : 0}%` })),
      el("div", { class: "wert", text: m ? m.prozent + " %" : "–" }));
  }) : [el("p", { class: "leise", text: "Noch kein Material gelernt." })]));

  const schluessel = JSON.stringify([messung?.zeit, messung?.schritt, messung?.modell, namen.length]);
  if (schluessel === wissenSchluessel) return;
  wissenSchluessel = schluessel;
  let w;
  try { w = await api("/api/wissen"); } catch { return; }
  const eigene = (w.messungen || []).filter(m => m.modell === messung?.modell).sort((a, b) => a.tokens_gesehen - b.tokens_gesehen);
  const farben = ["--s1", "--s2", "--s3", "--s4"];
  linienDiagramm($("#w-entwicklung"), namen.slice(0, 4).map((b, i) => ({ name: b, farbe: farben[i],
    punkte: eigene.filter(m => m.bereiche[b]).map(m => [m.tokens_gesehen, m.bereiche[b].prozent]) })),
    { ymin: 0, ymax: 100, yFormat: v => zahl(v) + " %", xFormat: tokens, xName: "Gelesen:", titel: "Verständnis pro Bereich", leer: "Erscheint nach dem ersten Lernen." });
  const mitProben = eigene.filter(m => m.proben?.length);
  if (!mitProben.length) { $("#w-proben").replaceChildren(el("p", { class: "leise", text: "Noch keine Proben beantwortet." })); return; }
  const erste = mitProben[0], letzte = mitProben[mitProben.length - 1];
  $("#w-proben").replaceChildren(...letzte.proben.map((p, i) => el("div", { class: "probe" }, el("div", { class: "frage", text: p.probe }),
    el("span", { class: "leise", text: "Früher" }), el("pre", { text: erste.proben[i]?.antwort ?? "–" }),
    el("span", { class: "leise", text: "Jetzt" }), el("pre", { text: p.antwort || "(leer)" }))));
}

// ------------------------------------------------------------------ Einstellungen
let kurveZeit = 0;
function einstellungenZeigen() {
  if (!S) return;
  const a = S.anpassungen || {};
  $("#farben").replaceChildren(...Object.entries(FARBEN).map(([n, f]) => el("button", {
    class: (a.farbe || "#257de0") === f ? "an" : "", style: `background:${f}`, title: n, "aria-label": "Farbe " + n,
    onclick: () => anpassen("farbe " + n) })));
  document.querySelectorAll("#modus button").forEach(b => b.classList.toggle("an", b.dataset.m === (a.modus || "automatisch")));
  $("#knopf-liste").replaceChildren(...(a.knoepfe?.length ? [el("p", { class: "leise", text: "Eigene Knöpfe:" }),
    el("ul", { class: "liste" }, a.knoepfe.map(k => el("li", {}, el("span", { text: k.text }),
      el("button", { class: "mini", text: "Entfernen", onclick: () => anpassen("knopf_weg " + k.text) }))))] : []));
  $("#quellen").replaceChildren(...S.quellen.map(q => el("li", {},
    el("span", {}, q.eigen ? `Hinzugefügte Dateien (${zahl(S.hochgeladen)})` : q.pfad, q.da ? null : el("span", { class: "leise", text: "  · nicht gefunden" })),
    q.eigen ? null : el("button", { class: "mini", text: "Entfernen", onclick: async () => { await api("/api/quellen", { aktion: "weg", pfad: q.pfad }); aktualisieren(); } }))));
  $("#ordner-waehlen").hidden = !S.windows;
  $("#werkzeug-liste").replaceChildren(...S.werkzeuge.map(w => el("div", { class: "wz" }, el("code", { text: w.name }), " – " + w.beschreibung,
    w.bestaetigen ? el("span", { class: "leise", text: " (fragt vorher)" }) : null)));
  $("#geraet").textContent = "Rechnet mit: " + S.geraet_name;
  $("#updates-an").checked = S.updates_an;
  $("#version").textContent = "Version " + S.version;
  const p = $("#protokoll"), unten = p.scrollTop + p.clientHeight >= p.scrollHeight - 5;
  p.textContent = S.aufgabe.log || "(noch nichts)"; if (unten) p.scrollTop = p.scrollHeight;
  if ($(".profi").open && Date.now() - kurveZeit > 10000) {
    kurveZeit = Date.now();
    const modell = S.training?.modell || (S.modelle["chat.pt"] ? "chat.pt" : "basis.pt");
    api("/api/verlauf?modell=" + encodeURIComponent(modell)).then(v =>
      linienDiagramm($("#lernkurve"), [{ name: "Training", farbe: "--s1", punkte: v.fehler }, { name: "Prüfung", farbe: "--s2", punkte: v.val }],
        { yFormat: x => zahl(x, 2), xName: "Schritt", titel: "Fehler über die Lernschritte", leer: "Noch kein Training." })).catch(() => {});
  }
}
document.querySelectorAll("#modus button").forEach(b => b.addEventListener("click", () => anpassen("modus " + b.dataset.m)));
$("#schrift-kleiner").addEventListener("click", () => anpassen("schrift kleiner"));
$("#schrift-groesser").addEventListener("click", () => anpassen("schrift größer"));
$("#rueckgaengig").addEventListener("click", () => anpassen("rückgängig"));
$("#zuruecksetzen").addEventListener("click", async () => { await api("/api/anpassung", { befehl: "zuruecksetzen" }); meldung("Aussehen zurückgesetzt."); aktualisieren(); });
$(".profi").addEventListener("toggle", () => { kurveZeit = 0; einstellungenZeigen(); });
$("#temperatur").addEventListener("input", e => ($("#temp-wert").textContent = e.target.value));
$("#quelle-form").addEventListener("submit", async e => {
  e.preventDefault();
  try { await api("/api/quellen", { aktion: "hinzu", pfad: $("#quelle-pfad").value.trim() }); $("#quelle-pfad").value = ""; meldung("Ordner angemeldet. Jetzt kannst du „Jetzt lernen“ klicken."); aktualisieren(); }
  catch (err) { meldung(err.message); }
});
$("#updates-an").addEventListener("change", async e => { meldung((await api("/api/updates", { an: e.target.checked })).meldung); });
$("#update-jetzt").addEventListener("click", async () => {
  meldung("Suche nach Updates …", 10000);
  try {
    const r = await api("/api/updates", {});
    meldung(r.meldung, 8000);
    if (r.neu && !r.neustart) setTimeout(() => location.reload(), 1500);
  } catch (e) { meldung(e.message); }
});
$("#sicherung-speichern").addEventListener("click", () => {
  location.href = "/api/sicherung?material=" + ($("#mit-material").checked ? 1 : 0);
  $("#sicherung-stand").textContent = "Die Sicherung wird in deinen Download-Ordner gespeichert. Bei viel Material dauert das etwas.";
});
$("#sicherung-laden").addEventListener("click", () => $("#sicherung-datei").click());
$("#sicherung-datei").addEventListener("change", async e => {
  const d = e.target.files[0]; e.target.value = "";
  if (!d) return;
  if (!confirm("Sicherung übernehmen? Das jetzige Gehirn, Wissen und die Chats auf diesem PC werden dabei ersetzt.")) return;
  const stand = $("#sicherung-stand");
  try {
    for (let v = 0; v < d.size; v += STUECK) {
      const teil = d.slice(v, v + STUECK), letzt = v + STUECK >= d.size;
      const r = await fetch(`/api/hochladen?ziel=sicherung&name=sicherung.zip&versatz=${v}&fertig=${letzt ? 1 : 0}`, { method: "PUT", body: teil });
      if (!r.ok) throw new Error("Hochladen fehlgeschlagen");
      stand.textContent = `Wird übernommen … ${zahl(100 * Math.min(1, (v + STUECK) / d.size))} %`;
    }
    const r = await api("/api/sicherung_laden", {});
    stand.textContent = r.meldung;
    setTimeout(() => location.reload(), 1500);
  } catch (err) { stand.textContent = err.message; }
});
$("#ordner-waehlen").addEventListener("click", async () => {
  meldung("Ordner-Auswahl öffnet sich …");
  try { const r = await api("/api/ordner_waehlen", {}); if (r.pfad) $("#quelle-pfad").value = r.pfad; } catch (e) { meldung(e.message); }
});

// ------------------------------------------------------------------ Start
chatsLaden().then(() => {
  aktuell = gespraeche[0] || null;
  if (!aktuell) neuesGespraech(); else chatZeigen();
  aktualisieren().then(chatZeigen);
});
window.addEventListener("resize", () => { wissenSchluessel = null; kurveZeit = 0; });
