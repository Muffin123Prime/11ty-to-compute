// ZIP lesen und schreiben, ganz im Browser und ohne Fremdcode.

const text = new TextDecoder();

export async function zipLesen(blob) {
  const kaputt = () => new Error("Diese ZIP-Datei lässt sich nicht lesen. Pack sie bitte neu.");
  const ende = await blob.slice(Math.max(0, blob.size - 65557)).arrayBuffer();
  const v = new DataView(ende);
  let i = ende.byteLength - 22;
  while (i >= 0 && v.getUint32(i, true) !== 0x06054b50) i--;
  if (i < 0) throw kaputt();
  const anzahl = v.getUint16(i + 10, true);
  const groesse = v.getUint32(i + 12, true);
  const start = v.getUint32(i + 16, true);
  if (anzahl === 0xffff || start === 0xffffffff) throw new Error("Diese ZIP-Datei ist zu groß.");

  const verzeichnis = await blob.slice(start, start + groesse).arrayBuffer();
  const d = new DataView(verzeichnis);
  const dateien = [];
  for (let p = 0, n = 0; n < anzahl; n++) {
    if (p + 46 > verzeichnis.byteLength || d.getUint32(p, true) !== 0x02014b50) throw kaputt();
    const flags = d.getUint16(p + 8, true);
    const methode = d.getUint16(p + 10, true);
    const gepackt = d.getUint32(p + 20, true);
    const nameLaenge = d.getUint16(p + 28, true);
    const lokal = d.getUint32(p + 42, true);
    const pfad = text.decode(new Uint8Array(verzeichnis, p + 46, nameLaenge)).replace(/\\/g, "/");
    p += 46 + nameLaenge + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
    if (pfad.endsWith("/")) continue;
    if (flags & 1) throw new Error("Diese ZIP-Datei hat ein Passwort. Bitte ohne Passwort packen.");
    if (methode !== 0 && methode !== 8) throw kaputt();
    const kopf = new DataView(await blob.slice(lokal, lokal + 30).arrayBuffer());
    const ab = lokal + 30 + kopf.getUint16(26, true) + kopf.getUint16(28, true);
    const roh = blob.slice(ab, ab + gepackt);
    dateien.push({
      pfad,
      blob: methode === 0 ? roh
        : await new Response(roh.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob().catch(() => { throw kaputt(); }),
    });
  }
  return dateien;
}

const TABELLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABELLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** @param dateien [{ pfad, daten: Uint8Array }] */
export function zipSchreiben(dateien) {
  const teile = [];
  const verzeichnis = [];
  let pos = 0;
  const jetzt = new Date();
  const zeit = (jetzt.getHours() << 11) | (jetzt.getMinutes() << 5) | (jetzt.getSeconds() >> 1);
  const datum = ((jetzt.getFullYear() - 1980) << 9) | ((jetzt.getMonth() + 1) << 5) | jetzt.getDate();
  for (const { pfad, daten } of dateien) {
    const name = new TextEncoder().encode(pfad);
    const gemeinsam = new DataView(new ArrayBuffer(26));
    gemeinsam.setUint16(0, 20, true);
    gemeinsam.setUint16(2, 0x0800, true); // Dateinamen in UTF-8
    gemeinsam.setUint16(6, zeit, true);
    gemeinsam.setUint16(8, datum, true);
    gemeinsam.setUint32(10, crc32(daten), true);
    gemeinsam.setUint32(14, daten.length, true);
    gemeinsam.setUint32(18, daten.length, true);
    gemeinsam.setUint16(22, name.length, true);
    teile.push(new Uint8Array([0x50, 0x4b, 3, 4]), gemeinsam.buffer, name, daten);
    const rest = new DataView(new ArrayBuffer(14));
    rest.setUint32(10, pos, true);
    verzeichnis.push(new Uint8Array([0x50, 0x4b, 1, 2, 20, 0]), gemeinsam.buffer, rest.buffer, name);
    pos += 30 + name.length + daten.length;
  }
  const laenge = verzeichnis.reduce((s, t) => s + t.byteLength, 0);
  const ende = new DataView(new ArrayBuffer(22));
  ende.setUint32(0, 0x06054b50, true);
  ende.setUint16(8, dateien.length, true);
  ende.setUint16(10, dateien.length, true);
  ende.setUint32(12, laenge, true);
  ende.setUint32(16, pos, true);
  return new Blob([...teile, ...verzeichnis, ende.buffer], { type: "application/zip" });
}
