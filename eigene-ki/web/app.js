"use strict";
// Oberfläche deiner KI. Alles läuft lokal, es wird nichts aus dem Internet geladen.

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const zahl = (n, st = 0) => Number(n || 0).toLocaleString("de-DE", { maximumFractionDigits: st, minimumFractionDigits: st });
function tokens(n) {
  n = n || 0;
  if (n >= 1e9) return zahl(n / 1e9, 2) + " Mrd.";
  if (n >= 1e6) return zahl(n / 1e6, n >= 1e8 ? 0 : 1) + " Mio.";
  if (n >= 1e3) return zahl(n / 1e3, 0) + " Tsd.";
  return zahl(n);
}
function bytes(n) {
  if (n >= 1e9) return zahl(n / 1e9, 1) + " GB";
  if (n >= 1e6) return zahl(n / 1e6, 1) + " MB";
  return zahl(Math.max(1, n / 1e3), 0) + " KB";
}
function dauer(s) {
  if (!isFinite(s) || s < 0) return "–";
  if (s < 90) return Math.round(s) + " s";
  if (s < 5400) return Math.round(s / 60) + " min";
  if (s < 172800) return zahl(s / 3600, 1) + " h";
  return zahl(s / 86400, 1) + " Tage";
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

// ------------------------------------------------------------------ Reiter
let reiter = "chat";
$$(".reiter button").forEach(b => b.addEventListener("click", () => {
  reiter = b.dataset.reiter;
  $$(".reiter button").forEach(x => x.setAttribute("aria-selected", x === b));
  $$(".seite").forEach(s => s.classList.toggle("aktiv", s.id === reiter));
  aktualisieren();
}));

// ------------------------------------------------------------------ Status
let S = null;
async function aktualisieren() {
  try { S = await api("/api/status"); } catch (e) { $("#kopf-zustand").textContent = "Keine Verbindung zur KI"; return; }
  kopfZeigen();
  if (reiter === "wissen") wissenZeigen();
  if (reiter === "material") materialZeigen();
  if (reiter === "training") trainingZeigen();
  if (reiter === "werkzeuge") werkzeugeZeigen();
  if (reiter === "chat") chatHinweis();
}
setInterval(() => { if (!document.hidden) aktualisieren(); }, 3000);

function kopfZeigen() {
  const t = S.training, a = S.aufgabe, k = $("#kopf-zustand");
  k.replaceChildren();
  if (t.laeuft) {
    k.append(el("span", {}, el("span", { class: "punkt an" }),
      `Training ${zahl(100 * (t.schritt - t.von) / Math.max(1, t.gesamt - t.von))} %`));
  } else if (a.laeuft) {
    k.append(el("span", {}, el("span", { class: "punkt an" }), a.name + " …"));
  }
  k.append(el("span", { text: S.geraet_name }));
}

// ------------------------------------------------------------------ Chat
const SPEICHER = "meine_ki_gespraeche";
let gespraeche = JSON.parse(localStorage.getItem(SPEICHER) || "[]");
let aktuell = null, laeuftChat = null;

function speichern() { localStorage.setItem(SPEICHER, JSON.stringify(gespraeche.slice(0, 200))); }
function neuesGespraech() {
  aktuell = { id: Date.now(), titel: "Neues Gespräch", zuege: [], zeit: Date.now() };
  gespraeche.unshift(aktuell); speichern(); chatZeigen();
}
function chatHinweis() {
  const chat = S.modelle["chat.pt"], basis = S.modelle["basis.pt"];
  $("#modell-hinweis").textContent = chat ? "Gesprächsmodell aktiv"
    : basis ? "Nur Vortraining: sie schreibt Text weiter (Gesprächs-Training fehlt noch)" : "Noch nicht trainiert";
}
function inhaltDarstellen(ziel, text) {
  // ```Code``` als Block anzeigen, Rest als Text (alles sicher über textContent)
  ziel.replaceChildren();
  text.split(/```/).forEach((teil, i) => {
    if (i % 2) ziel.append(el("pre", { text: teil.replace(/^[\w+-]*\n/, "") }));
    else if (teil) ziel.append(document.createTextNode(teil));
  });
}
function nachrichtElement(zug, index) {
  const [rolle, text] = zug;
  if (rolle === "werkzeug") {
    const [name, ...rest] = text.split("\n");
    return el("div", { class: "werkzeug-karte" }, el("b", { text: "Werkzeug: " + name }), rest.length ? " – " + rest.join(" ") : "");
  }
  if (rolle === "ergebnis") return el("div", { class: "werkzeug-karte" }, el("b", { text: "Ergebnis: " }), text);
  const inhalt = el("div", { class: "inhalt" });
  inhaltDarstellen(inhalt, text);
  const n = el("div", { class: "nachricht " + rolle }, inhalt);
  if (rolle === "ki" && index != null) {
    n.append(el("div", { class: "aktionen" },
      el("button", { class: "knopf klein", text: "Korrigieren & merken", title: "Antwort verbessern; sie lernt es beim Dazulernen", onclick: () => korrigieren(n, index) }),
      el("button", { class: "knopf klein", text: "Gut so, merken", onclick: () => merken(index) })));
  }
  return n;
}
function chatZeigen() {
  const liste = $("#gespraech-liste");
  liste.replaceChildren(...gespraeche.map(g => el("li", { class: g === aktuell ? "aktiv" : "", onclick: () => { aktuell = g; chatZeigen(); } },
    el("span", { text: g.titel }),
    el("button", { text: "✕", title: "Löschen", "aria-label": "Gespräch löschen", onclick: e => {
      e.stopPropagation(); gespraeche = gespraeche.filter(x => x !== g); speichern();
      if (aktuell === g) aktuell = gespraeche[0] || null; if (!aktuell) neuesGespraech(); else chatZeigen(); } }))));
  const box = $("#nachrichten");
  box.replaceChildren();
  if (!aktuell.zuege.length) {
    box.append(el("div", { class: "leer" }, el("p", { text: "Deine eigene KI. Sie weiß nur, was du ihr beigebracht hast." }),
      el("p", { class: "leise", text: "Gute Antworten kannst du merken, schlechte korrigieren. Beides lernt sie beim nächsten Dazulernen." })));
  }
  aktuell.zuege.forEach((z, i) => box.append(nachrichtElement(z, i)));
  box.scrollTop = box.scrollHeight;
}
async function senden(text) {
  if (laeuftChat) { laeuftChat.abort(); return; }
  if (!text.trim()) return;
  const weiter = $("#weiterschreiben").checked;
  aktuell.zuege.push(["nutzer", text]);
  if (aktuell.titel === "Neues Gespräch") aktuell.titel = text.slice(0, 40);
  chatZeigen();
  const box = $("#nachrichten");
  const inhalt = el("div", { class: "inhalt tippt" });
  const blase = el("div", { class: "nachricht ki" }, inhalt);
  box.append(blase);
  let antwort = "";
  const neue = [];
  laeuftChat = new AbortController();
  $("#senden").textContent = "Stopp";
  try {
    const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, signal: laeuftChat.signal,
      body: JSON.stringify({ verlauf: aktuell.zuege, text, weiter, temperatur: +$("#temperatur").value, laenge: +$("#laenge").value }) });
    const leser = r.body.getReader(), dec = new TextDecoder();
    let puffer = "";
    for (;;) {
      const { done, value } = await leser.read();
      if (done) break;
      puffer += dec.decode(value, { stream: true });
      let nl;
      while ((nl = puffer.indexOf("\n")) >= 0) {
        const ev = JSON.parse(puffer.slice(0, nl)); puffer = puffer.slice(nl + 1);
        if (ev.art === "text") { antwort += ev.text; inhaltDarstellen(inhalt, (weiter ? text : "") + antwort); }
        if (ev.art === "frage") blase.before(rueckfrage(ev));
        if (ev.art === "werkzeug") blase.before(nachrichtElement(["werkzeug", ev.name + "\n" + ev.eingabe]), nachrichtElement(["ergebnis", ev.ergebnis]));
        if (ev.art === "fertig" && ev.neue_zuege) neue.push(...ev.neue_zuege);
        box.scrollTop = box.scrollHeight;
      }
    }
  } catch (e) { if (e.name !== "AbortError") antwort += "\n[Fehler: " + e.message + "]"; }
  laeuftChat = null;
  $("#senden").textContent = "Senden";
  if (neue.length) aktuell.zuege.push(...neue);
  else aktuell.zuege.push(["ki", antwort.trim()]);
  aktuell.zeit = Date.now(); speichern(); chatZeigen();
}
function rueckfrage(ev) {
  // Ein Werkzeug will etwas an deinem PC tun: erst fragen
  const karte = el("div", { class: "werkzeug-karte" }, el("b", { text: `Die KI will „${ev.name}“ benutzen` }),
    ev.eingabe ? el("pre", { text: ev.eingabe }) : null);
  const antwort = async ja => { await api("/api/erlauben", { id: ev.id, ja }); knoepfe.replaceChildren(ja ? "Erlaubt" : "Abgelehnt"); };
  const knoepfe = el("div", { class: "aktionen" },
    el("button", { class: "knopf klein haupt", text: "Erlauben", onclick: () => antwort(true) }),
    el("button", { class: "knopf klein", text: "Ablehnen", onclick: () => antwort(false) }));
  karte.append(knoepfe);
  return karte;
}
function korrigieren(n, index) {
  const feld = el("textarea", { class: "code" });
  feld.value = aktuell.zuege[index][1];
  n.replaceChildren(el("p", { class: "leise", text: "So hätte die Antwort lauten sollen:" }), feld,
    el("div", { class: "aktionen" },
      el("button", { class: "knopf klein haupt", text: "Merken", onclick: () => { aktuell.zuege[index][1] = feld.value; speichern(); merken(index); chatZeigen(); } }),
      el("button", { class: "knopf klein", text: "Abbrechen", onclick: chatZeigen })));
  feld.focus();
}
async function merken(index) {
  try { const r = await api("/api/merken", { zuege: aktuell.zuege.slice(0, index + 1) }); meldung(r.meldung || r.fehler); }
  catch (e) { meldung(e.message); }
}
$("#chat-form").addEventListener("submit", e => { e.preventDefault(); const t = $("#chat-text"); const v = t.value; t.value = ""; senden(v); });
$("#chat-text").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#chat-form").requestSubmit(); } });
$("#neues-gespraech").addEventListener("click", neuesGespraech);
$("#temperatur").addEventListener("input", e => ($("#temp-wert").textContent = e.target.value));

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
  const B = Math.max(320, ziel.clientWidth), H = opt.hoehe || 260, R = { o: 12, r: 140, u: 28, l: 44 };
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
  for (const v of schoeneSchritte(xmin, xmax, 6)) {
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
  // Beschriftung am Linienende, ohne Überlappung
  if (reihen.length <= 4) {
    enden.sort((a, b) => a.y - b.y);
    for (let i = 1; i < enden.length; i++) if (enden[i].y - enden[i - 1].y < 14) enden[i].y = enden[i - 1].y + 14;
    for (const e of enden) {
      const t = s("text", { class: "beschriftung", x: e.x + 8, y: e.y + 4 });
      const name = e.r.name.length > 16 ? e.r.name.slice(0, 15) + "…" : e.r.name;
      t.textContent = `${name} ${(opt.yFormat || zahl)(e.wert)}`; svg.append(t);
    }
  }
  // Hover: Fadenkreuz + Tooltip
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

// ------------------------------------------------------------------ Wissen
function kachel(titel, wert, unter) {
  return el("div", { class: "kachel" }, el("div", { class: "titel", text: titel }), el("div", { class: "wert", text: wert }), el("div", { class: "unter", text: unter }));
}
let wissenSchluessel = null;
async function wissenZeigen(erzwingen) {
  const meta = S.meta || {}, basis = S.modelle["basis.pt"], chat = S.modelle["chat.pt"];
  const ziel = basis ? 20 * basis.parameter : 0;
  $("#wissen-kacheln").replaceChildren(
    kachel("Gehirn", basis ? tokens(basis.parameter) + " Parameter" : "–", basis ? "Größe: " + (basis.groesse || "?") : "noch nicht trainiert"),
    kachel("Trainiert", basis ? zahl(Math.min(999, 100 * basis.tokens_gesehen / ziel)) + " %" : "0 %",
      basis ? `${tokens(basis.tokens_gesehen)} von ${tokens(ziel)} Tokens gesehen` : "Faustregel: 20 Tokens pro Parameter"),
    kachel("Lernmaterial", tokens(meta.tokens) + " Tokens", meta.tokens ? `≈ ${zahl(meta.tokens / 3e8, 1)} GB · ${zahl(meta.dateien)} Dateien` : "noch nichts vorbereitet"),
    kachel("Lerngespräche", zahl(meta.chat_gespraeche || 0), chat ? "Gesprächs-Training: erledigt" : "Gesprächs-Training: fehlt"));

  $("#empfehlungen").replaceChildren(...(S.empfehlungen.length ? S.empfehlungen : [["info", "Nichts Dringendes. Mehr Material und mehr Training machen sie immer besser."]])
    .map(([w, t]) => el("li", {}, el("span", { class: "marke-stufe " + w, text: { wichtig: "Wichtig", hinweis: "Hinweis", info: "Info" }[w] }), el("span", { text: t }))));

  const messung = S.letzte_messung, bereiche = meta.bereiche || {};
  const namen = Object.keys(bereiche);
  if (!namen.length) $("#bereiche").replaceChildren(el("p", { class: "leise", text: "Noch kein Material vorbereitet." }));
  else {
    const zeilen = namen.map(b => {
      const m = messung?.bereiche?.[b];
      return el("tr", {}, el("td", { text: b }),
        el("td", { style: "width:35%" }, el("div", { class: "balken", title: m ? `Fehler ${m.fehler}` : "" }, el("div", { style: `width:${m ? m.prozent : 0}%` }))),
        el("td", { class: "zahl", text: m ? m.prozent + " %" : "–" }),
        el("td", { text: m ? m.stufe : (bereiche[b].pruef_datei && !messung ? "noch nicht gemessen" : "zu wenig zum Messen") }),
        el("td", { class: "zahl", text: tokens(bereiche[b].tokens) }));
    });
    $("#bereiche").replaceChildren(el("table", { class: "balken-tabelle" },
      el("thead", {}, el("tr", {}, ["Bereich", "Verständnis", "", "Stufe", "Material"].map(t => el("th", { text: t })))), el("tbody", {}, zeilen)));
  }

  // Diagramm und Proben nur neu zeichnen, wenn es eine neue Messung gibt
  const schluessel = JSON.stringify([messung?.zeit, messung?.schritt, messung?.modell, namen.length]);
  if (schluessel === wissenSchluessel && !erzwingen) return;
  wissenSchluessel = schluessel;
  let w;
  try { w = await api("/api/wissen"); } catch { return; }
  const mess = w.messungen || [];
  const modellName = messung?.modell;
  // Zeitachse: gesehene Tokens (zählt auch über Dazulernen hinweg immer weiter)
  const eigene = mess.filter(m => m.modell === modellName).sort((a, b) => a.tokens_gesehen - b.tokens_gesehen);
  const top = namen.slice(0, 4), farben = ["--s1", "--s2", "--s3", "--s4"];
  linienDiagramm($("#entwicklung"), top.map((b, i) => ({ name: b, farbe: farben[i],
    punkte: eigene.filter(m => m.bereiche[b]).map(m => [m.tokens_gesehen, m.bereiche[b].prozent]) })),
    { ymin: 0, ymax: 100, yFormat: v => zahl(v) + " %", xFormat: tokens, xName: "Tokens gesehen:", titel: "Verständnis pro Bereich über das Training", leer: "Nach dem ersten Speichern im Training erscheint hier die Entwicklung." });

  const mitProben = eigene.filter(m => m.proben?.length);
  const box = $("#proben");
  if (!mitProben.length) { box.replaceChildren(el("p", { class: "leise", text: "Noch keine Proben beantwortet." })); return; }
  const erste = mitProben[0], letzte = mitProben[mitProben.length - 1];
  box.replaceChildren(...letzte.proben.map((p, i) => el("div", { class: "probe" }, el("div", { class: "frage", text: p.probe }),
    el("div", { class: "probe-vergleich" },
      el("div", {}, el("span", { class: "leise", text: `Früher (nach ${tokens(erste.tokens_gesehen)} Tokens)` }), el("pre", { text: erste.proben[i]?.antwort ?? "–" })),
      el("div", {}, el("span", { class: "leise", text: `Jetzt (nach ${tokens(letzte.tokens_gesehen)} Tokens)` }), el("pre", { text: p.antwort || "(leer)" }))))));
}

// ------------------------------------------------------------------ Lernmaterial
function materialZeigen() {
  const meta = S.meta || {};
  $("#quellen").replaceChildren(...S.quellen.map(q => el("li", {},
    el("span", {}, q.pfad, q.eigen ? el("span", { class: "leise", text: "  (Standard-Ordner)" }) : null, q.da ? null : el("span", { class: "fehlt", text: "  nicht gefunden" })),
    q.eigen ? null : el("button", { class: "knopf klein", text: "Entfernen", onclick: async () => { await api("/api/quellen", { aktion: "weg", pfad: q.pfad }); aktualisieren(); } }))));
  $("#material-info").textContent = meta.tokens
    ? `Zuletzt vorbereitet: ${meta.zeit || "?"} · ${zahl(meta.dateien)} Dateien · ${tokens(meta.tokens)} Tokens (≈ ${zahl(meta.tokens / 3e8, 1)} GB). Nach neuem Material erneut vorbereiten.`
    : "Noch nichts vorbereitet. Ordner anmelden oder Dateien hochladen, dann 'Material vorbereiten'.";
  const b = meta.bereiche || {}, max = Math.max(1, ...Object.values(b).map(v => v.tokens));
  $("#material-bereiche").replaceChildren(Object.keys(b).length ? el("table", { class: "balken-tabelle" },
    el("thead", {}, el("tr", {}, ["Bereich", "", "Tokens", "Dateien", "Größe"].map(t => el("th", { text: t })))),
    el("tbody", {}, Object.entries(b).map(([n, v]) => el("tr", {}, el("td", { text: n }),
      el("td", { style: "width:40%" }, el("div", { class: "balken" }, el("div", { style: `width:${100 * v.tokens / max}%` }))),
      el("td", { class: "zahl", text: tokens(v.tokens) }), el("td", { class: "zahl", text: zahl(v.dateien) }),
      el("td", { class: "zahl", text: bytes(v.bytes) }))))) : "");
  $("#gespraech-info").textContent = `${S.gespraech_dateien} Gesprächsdatei(en) im Ordner · ${zahl(meta.chat_gespraeche || 0)} Gespräche vorbereitet`;
  $("#neu-info").textContent = S.neu_dateien ? `${S.neu_dateien} Datei(en) warten im Ordner neu/` : "Der Ordner neu/ ist leer.";
}
$("#quelle-form").addEventListener("submit", async e => {
  e.preventDefault();
  try { await api("/api/quellen", { aktion: "hinzu", pfad: $("#quelle-pfad").value.trim() }); $("#quelle-pfad").value = ""; meldung("Ordner angemeldet. Jetzt 'Material vorbereiten'."); aktualisieren(); }
  catch (err) { meldung(err.message); }
});
// Desktop-App: echter Ordner-Auswahldialog
window.addEventListener("pywebviewready", () => {
  const k = $("#ordner-waehlen"); k.hidden = false;
  k.addEventListener("click", async () => { const p = await window.pywebview.api.ordner_waehlen(); if (p) $("#quelle-pfad").value = p; });
});

// Hochladen in Stücken (auch für sehr große Dateien)
const STUECK = 8 * 1024 * 1024;
async function hochladen(dateien) {
  dateien = dateien.filter(d => d.size > 0);
  if (!dateien.length) return;
  const gesamt = dateien.reduce((s, d) => s + d.size, 0);
  let fertig = 0;
  const balken = $("#hochladen-balken"); balken.hidden = false;
  for (const [i, d] of dateien.entries()) {
    const name = d.relPfad || d.webkitRelativePath || d.name;
    for (let v = 0; v < d.size || v === 0; v += STUECK) {
      const teil = d.slice(v, v + STUECK);
      const letzt = v + STUECK >= d.size;
      const r = await fetch(`/api/hochladen?name=${encodeURIComponent(name)}&versatz=${v}&fertig=${letzt ? 1 : 0}`, { method: "PUT", body: teil });
      if (!r.ok) { meldung("Fehler beim Hochladen von " + name); return; }
      fertig += teil.size; balken.value = fertig / gesamt;
      $("#hochladen-stand").textContent = `${i + 1}/${dateien.length} Dateien · ${zahl(fertig / 1e6, 1)} von ${zahl(gesamt / 1e6, 1)} MB`;
      if (letzt) break;
    }
  }
  meldung("Hochgeladen nach daten/hochgeladen. Jetzt 'Material vorbereiten'.");
}
async function eintraegeLesen(eintrag, pfad = "") {
  if (eintrag.isFile) return [await new Promise(ok => eintrag.file(f => { f.relPfad = pfad + f.name; ok(f); }))];
  const leser = eintrag.createReader(), alle = [];
  for (;;) { const teil = await new Promise(ok => leser.readEntries(ok)); if (!teil.length) break; alle.push(...teil); }
  return (await Promise.all(alle.map(e => eintraegeLesen(e, pfad + eintrag.name + "/")))).flat();
}
const ablage = $("#ablage");
ablage.addEventListener("dragover", e => { e.preventDefault(); ablage.classList.add("drueber"); });
ablage.addEventListener("dragleave", () => ablage.classList.remove("drueber"));
ablage.addEventListener("drop", async e => {
  e.preventDefault(); ablage.classList.remove("drueber");
  const eintraege = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  hochladen(eintraege.length ? (await Promise.all(eintraege.map(x => eintraegeLesen(x)))).flat() : [...e.dataTransfer.files]);
});
$("#datei-wahl").addEventListener("change", e => hochladen([...e.target.files]));
$("#ordner-wahl").addEventListener("change", e => hochladen([...e.target.files]));

// ------------------------------------------------------------------ Aufgaben & Training
async function aufgabe(art, optionen = {}) {
  try { await api("/api/aufgabe", { art, optionen }); meldung("Gestartet. Fortschritt im Reiter 'Training'."); aktualisieren(); }
  catch (e) { meldung(e.message); }
}
document.addEventListener("click", e => { const b = e.target.closest("[data-aufgabe]"); if (b) aufgabe(b.dataset.aufgabe); });
$("#vortraining-start").addEventListener("click", () => aufgabe("vortraining", { groesse: $("#groesse").value, schritte: +$("#schritte").value }));
$("#weiter-start").addEventListener("click", () => aufgabe("vortraining", { weiter: true, schritte: +$("#weitere-schritte").value }));
$("#chat-start").addEventListener("click", () => aufgabe("chat_training", { schritte: +$("#chat-schritte").value }));
$("#stopp").addEventListener("click", async () => meldung((await api("/api/stopp", {})).meldung));
$("#kurve-modell").addEventListener("change", () => { kurveGewaehlt = true; kurveZeit = 0; trainingZeigen(); });
$("#groesse").addEventListener("change", groesseHinweis);

const VRAM = { test: "keine Grafikkarte nötig", klein: "ab 6–8 GB", mittel: "ab 12 GB", gross: "ab 24 GB", riesig: "48 GB oder 2 Karten" };
function groesseHinweis() {
  const g = S?.groessen?.[$("#groesse").value];
  if (!g) return;
  $("#groesse-hinweis").textContent = `${tokens(g.parameter)} Parameter · Grafikkarte ${VRAM[$("#groesse").value]} · ideal ab ${tokens(20 * g.parameter)} Tokens Material`;
}
let kurveZeit = 0, kurveGewaehlt = false;
function trainingZeigen() {
  const t = S.training, a = S.aufgabe, stand = $("#training-stand");
  if (t.laeuft && !kurveGewaehlt && t.modell) { $("#kurve-modell").value = t.modell; kurveGewaehlt = true; kurveZeit = 0; }
  if (!$("#groesse").options.length) {
    const gb = +((S.geraet_name.match(/\((\d+) GB\)/) || [])[1] || 0);
    const vorschlag = gb >= 40 ? "riesig" : gb >= 22 ? "gross" : gb >= 11 ? "mittel" : gb >= 6 ? "klein" : "test";
    for (const [n, g] of Object.entries(S.groessen)) $("#groesse").append(el("option", { value: n, selected: n === vorschlag, text: `${n} (${tokens(g.parameter)})` }));
    groesseHinweis();
  }
  const basis = S.modelle["basis.pt"];
  $("#neues-training").hidden = !!basis; $("#weiter-training").hidden = !basis;
  if (basis) $("#basis-info").textContent = `Vorhanden: basis.pt · ${basis.groesse || "?"} · ${zahl(basis.schritt)} Schritte · ${tokens(basis.tokens_gesehen)} Tokens gesehen. Ganz neu anfangen: modelle/basis.pt umbenennen.`;

  if (t.laeuft) {
    const anteil = (t.schritt - t.von) / Math.max(1, t.gesamt - t.von);
    stand.replaceChildren(el("div", { class: "zeile zwischen" }, el("h2", { text: (t.modus === "chat" ? "Gesprächs-Training" : "Vortraining") + " läuft" }),
      el("span", { class: "leise", text: t.messung ? "misst gerade das Wissen …" : "" })),
      el("div", { class: "fortschritt" }, el("div", { style: `width:${100 * anteil}%` })),
      el("div", { class: "werte" },
        el("div", {}, "Schritt", el("b", { text: `${zahl(t.schritt)} / ${zahl(t.gesamt)}` })),
        el("div", {}, "Fehler", el("b", { text: t.fehler != null ? zahl(t.fehler, 3) : "–" })),
        el("div", {}, "Prüf-Fehler", el("b", { text: t.val != null ? zahl(t.val, 3) : "–" })),
        el("div", {}, "Geschwindigkeit", el("b", { text: t.tokens_pro_s ? tokens(t.tokens_pro_s) + " Tokens/s" : "–" })),
        el("div", {}, "Restzeit", el("b", { text: dauer(t.rest_s) })),
        el("div", {}, "Gerät", el("b", { text: t.geraet === "cuda" ? "Grafikkarte" : t.geraet }))));
  } else {
    stand.replaceChildren(el("h2", { text: a.laeuft ? a.name + " läuft …" : "Gerade läuft kein Training" }),
      el("p", { class: "leise", text: a.laeuft ? "Details im Protokoll unten." : (a.rc != null ? `Letzte Aufgabe (${a.name}) beendet${a.rc ? " mit Fehler, siehe Protokoll" : ""}.` : "Wähle unten, was sie lernen soll.") }));
  }
  const p = $("#protokoll"), unten = p.scrollTop + p.clientHeight >= p.scrollHeight - 5;
  p.textContent = a.log || "(noch nichts)"; if (unten) p.scrollTop = p.scrollHeight;

  if (Date.now() - kurveZeit > 10000) {
    kurveZeit = Date.now();
    api("/api/verlauf?modell=" + encodeURIComponent($("#kurve-modell").value)).then(v =>
      linienDiagramm($("#lernkurve"), [{ name: "Training", farbe: "--s1", punkte: v.fehler }, { name: "Prüfung", farbe: "--s2", punkte: v.val }],
        { yFormat: x => zahl(x, 2), xName: "Schritt", titel: "Fehler über die Lernschritte", leer: "Noch kein Training für dieses Modell." }));
  }
}

// ------------------------------------------------------------------ Werkzeuge
function werkzeugeZeigen() {
  $("#werkzeug-liste").replaceChildren(el("table", { class: "balken-tabelle" },
    el("thead", {}, el("tr", {}, ["Name", "Was es macht", "Beispiel-Eingabe", "Fragt vorher"].map(t => el("th", { text: t })))),
    el("tbody", {}, S.werkzeuge.map(w => el("tr", {}, el("td", {}, el("code", { text: w.name })), el("td", { text: w.beschreibung }),
      el("td", {}, el("code", { text: w.beispiel || "–" })), el("td", { text: w.bestaetigen ? "ja" : "nein" }))))));
}
$("#werkzeuge-neu").addEventListener("click", async () => { await api("/api/werkzeuge/neu_laden", {}); aktualisieren(); meldung("Werkzeuge neu geladen."); });

// ------------------------------------------------------------------ Start
aktuell = gespraeche[0] || null;
if (!aktuell) neuesGespraech(); else chatZeigen();
aktualisieren();
window.addEventListener("resize", () => { kurveZeit = 0; if (reiter === "wissen") wissenZeigen(true); if (reiter === "training") trainingZeigen(); });
