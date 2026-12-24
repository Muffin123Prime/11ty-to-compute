// Macht aus dem, was reingeworfen wurde, eine saubere Dateiliste.
import { zipLesen } from "./zip.js";

const MUELL = /(^|\/)(__MACOSX|node_modules|\.git|\.netlify|\.DS_Store|Thumbs\.db|desktop\.ini|\._[^/]*|\.env[^/]*)(\/|$)/i;

// Muss sofort beim Ablegen laufen: Danach gibt der Browser die Ordner nicht mehr her.
export function ausAblage(uebertragung) {
  const eintraege = [...uebertragung.items]
    .filter((i) => i.kind === "file")
    .map((i) => i.webkitGetAsEntry?.() ?? i.getAsFile());
  return Promise.all(eintraege.map(laufen)).then((l) => l.flat());
}
async function laufen(e) {
  if (e instanceof File) return [{ pfad: e.name, blob: e }];
  if (!e) return [];
  const pfad = e.fullPath.replace(/^\//, "");
  if (MUELL.test(pfad)) return [];
  if (e.isFile) return [{ pfad, blob: await new Promise((ok, nein) => e.file(ok, nein)) }];
  const leser = e.createReader();
  const kinder = [];
  // readEntries liefert höchstens 100 Einträge auf einmal.
  for (;;) {
    const stapel = await new Promise((ok, nein) => leser.readEntries(ok, nein));
    if (!stapel.length) break;
    kinder.push(...stapel);
  }
  return (await Promise.all(kinder.map(laufen))).flat();
}
export const ausAuswahl = (dateien) =>
  [...dateien].map((f) => ({ pfad: f.webkitRelativePath || f.name, blob: f }));

/** @returns {{dateien: {pfad, blob}[], name: string}} */
export async function einpacken(liste) {
  let name = "";
  if (liste.length === 1 && /\.zip$/i.test(liste[0].pfad)) {
    name = liste[0].pfad;
    liste = await zipLesen(liste[0].blob);
  }
  liste = liste
    .map((d) => ({ ...d, pfad: d.pfad.replace(/^(\.?\/)+/, "") }))
    .filter((d) => d.pfad && !MUELL.test(d.pfad));
  if (!liste.length) throw new Error("Da waren keine brauchbaren Dateien drin.");

  // Alles steckt in einem Ordner? Dann ist dessen Inhalt die Website.
  for (;;) {
    const ordner = liste[0].pfad.split("/")[0] + "/";
    if (!liste.every((d) => d.pfad.startsWith(ordner))) break;
    name ||= ordner.slice(0, -1);
    liste = liste.map((d) => ({ ...d, pfad: d.pfad.slice(ordner.length) }));
  }

  const hat = (p) => liste.some((d) => d.pfad === p);
  // Ganzes Entwicklungsprojekt: Nur der fertig gebaute Ordner ist die Website.
  if (hat("package.json")) {
    const bau = ["dist", "build", "out", "_site", "public"].find((o) => hat(`${o}/index.html`));
    if (bau)
      liste = liste.filter((d) => d.pfad.startsWith(`${bau}/`)).map((d) => ({ ...d, pfad: d.pfad.slice(bau.length + 1) }));
    else if (!hat("index.html") || liste.some((d) => /^src\/.*\.(jsx|tsx|vue|svelte)$/.test(d.pfad)))
      throw new Error("Das ist der Quellcode eines Projekts, noch keine fertige Website. Wirf den Ordner „dist“ oder „build“ rein.");
  }

  const seiten = liste.filter((d) => /^[^/]+\.html?$/i.test(d.pfad));
  if (!liste.some((d) => d.pfad === "index.html")) {
    const start = seiten.find((d) => /^index\.html?$/i.test(d.pfad)) ?? (seiten.length === 1 ? seiten[0] : null);
    // Als zusätzliche Datei, damit alte Links auf den Originalnamen weiter gehen.
    if (start) liste = [...liste, { pfad: "index.html", blob: start.blob }];
    else if (liste.every((d) => /\.(jsx|tsx|vue|svelte)$/i.test(d.pfad)))
      throw new Error("Diese Datei kann ein Browser nicht direkt anzeigen. Lass sie dir als eine einzelne HTML-Datei geben.");
  }

  // Name der Seite: erst der Titel, sonst der Datei- oder Ordnername.
  const index = liste.find((d) => d.pfad === "index.html");
  const titel = index && /<title[^>]*>([^<]{2,120})<\/title>/i.exec(await index.blob.slice(0, 100_000).text())?.[1];
  const roh = new DOMParser().parseFromString(titel ?? "", "text/html").body.textContent.trim();
  const datei = name || (seiten[0] ?? liste[0]).pfad.split("/").pop();
  const ausDatei = datei.replace(/\.[^.]+$/, "");
  const nichtssagend = /^(index|untitled|document|unbenannt|dokument|download|react app|vite.*)$/i;
  name = [roh, ausDatei].find((n) => n && !nichtssagend.test(n)) ?? "";
  return { dateien: liste, name };
}
