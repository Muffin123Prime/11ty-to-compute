// Spricht mit dem Server.
//
// Der Anmeldeschlüssel: Haben die Seiten eine eigene Adresse, bleibt man dauerhaft
// angemeldet. Beim Ausprobieren ohne getrennte Adressen könnte eine reingeworfene
// Seite den localStorage mitlesen. Dann kommt er nur in den sessionStorage dieses Tabs.
const FACH = "reinwurf-schluessel";
const BEKANNT = "reinwurf-bekannt"; // hier war schon jemand angemeldet: Anmelden statt Registrieren zeigen
let dauerhaft = false;
export let maxDatei = 25 * 1024 * 1024;
export let aufAbmelden = () => {};
export const beiAbmelden = (fn) => (aufAbmelden = fn);

export async function status() {
  const s = await (await fetch("/_api/status")).json();
  dauerhaft = s.getrennt;
  maxDatei = s.maxDatei;
  return s;
}
const fach = () => (dauerhaft ? localStorage : sessionStorage);
export const angemeldet = () => !!fach().getItem(FACH);
export const abmelden = () => fach().removeItem(FACH);
export const bekannt = () => !!localStorage.getItem(BEKANNT);
/** Anmelden, registrieren, Passwort setzen: Alle antworten mit einem neuen Schlüssel. */
export async function sitzung(weg, daten, method = "POST") {
  const antwort = await ruf(weg, { method, daten });
  fach().setItem(FACH, antwort.schluessel);
  localStorage.setItem(BEKANNT, "1");
  return antwort;
}

const kopf = () => ({ authorization: `Bearer ${fach().getItem(FACH) ?? ""}` });

function pruefen(status, text, weg) {
  if (status >= 200 && status < 300) return;
  let fehler;
  try {
    fehler = JSON.parse(text).fehler;
  } catch { /* keine Antwort von uns */ }
  if (status === 401 && weg !== "anmelden") {
    abmelden();
    aufAbmelden();
  }
  throw new Error(fehler ?? (status === 413 ? "Die Datei ist zu groß." : `Der Server antwortet nicht richtig (${status}).`));
}
const keinNetz = () => new Error("Keine Verbindung. Prüf dein Internet und versuch es nochmal.");

export async function ruf(weg, { method = "GET", daten } = {}) {
  const r = await fetch(`/_api/${weg}`, {
    method,
    headers: { ...kopf(), ...(daten && { "content-type": "application/json" }) },
    body: daten && JSON.stringify(daten),
  }).catch(() => { throw keinNetz(); });
  const text = await r.text();
  pruefen(r.status, text, weg);
  return JSON.parse(text);
}

export async function inhaltHolen(hash) {
  const r = await fetch(`/_api/inhalte/${hash}`, { headers: kopf() }).catch(() => { throw keinNetz(); });
  if (!r.ok) pruefen(r.status, await r.text(), "inhalte");
  return new Uint8Array(await r.arrayBuffer());
}

// XMLHttpRequest, weil fetch keinen Fortschritt beim Hochladen meldet.
function einzeln(blob, melden) {
  return new Promise((ok, nein) => {
    const x = new XMLHttpRequest();
    x.open("POST", "/_api/inhalte");
    x.setRequestHeader("authorization", kopf().authorization);
    x.upload.onprogress = (e) => melden(e.loaded);
    x.onerror = () => nein(keinNetz());
    x.onload = () => {
      try {
        pruefen(x.status, x.responseText, "inhalte");
        ok(JSON.parse(x.responseText));
      } catch (e) {
        nein(e);
      }
    };
    x.send(blob);
  });
}

/** Lädt alle Dateien hoch und liefert [{ pfad, hash }]. */
export async function hochladen(dateien, fortschritt = () => {}) {
  const dick = dateien.find((d) => d.blob.size > maxDatei);
  if (dick) throw new Error(`„${dick.pfad}“ ist zu groß. Pro Datei gehen höchstens ${Math.floor(maxDatei / 1048576)} MB.`);
  const gesamt = dateien.reduce((s, d) => s + d.blob.size, 0) || 1;
  const stand = new Map();
  const melden = () => fortschritt(Math.min(1, [...stand.values()].reduce((a, b) => a + b, 0) / gesamt));
  const ergebnis = new Array(dateien.length);
  let naechste = 0;
  let abbruch = false;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (naechste < dateien.length && !abbruch) {
        const i = naechste++;
        const d = dateien[i];
        try {
          const { hash } = await einzeln(d.blob, (n) => (stand.set(i, Math.min(n, d.blob.size)), melden()));
          stand.set(i, d.blob.size);
          melden();
          ergebnis[i] = { pfad: d.pfad, hash };
        } catch (e) {
          abbruch = true;
          throw e;
        }
      }
    }),
  );
  return ergebnis;
}
