// Alles, was Reinwurf sich merkt, liegt in einer SQLite-Datenbank: Seiten,
// Versionen, Dateien, Zähler und Nachrichten.
//
// `db` ist ein winziger Adapter mit zwei Funktionen:
//   alle(sql, ...werte)  -> Array von Zeilen
//   zusammen(fn)         -> fn läuft als eine Transaktion
import { tag, zufall } from "./werkzeug.js";

const BROCKEN = 1024 * 1024; // Dateien werden in 1-MB-Stücken abgelegt
export const VERSIONEN = 20; // so viele ältere Stände bleiben pro Seite erhalten
const STUNDE = 3600_000;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS einstellungen (name TEXT PRIMARY KEY, wert TEXT) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS seiten (
     id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, domain TEXT UNIQUE,
     version INTEGER, passwort TEXT, pause INTEGER NOT NULL DEFAULT 0, spa INTEGER NOT NULL DEFAULT 0,
     ablauf INTEGER, erstellt INTEGER NOT NULL, geaendert INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS versionen (
     id INTEGER PRIMARY KEY AUTOINCREMENT, seite INTEGER NOT NULL, erstellt INTEGER NOT NULL,
     notiz TEXT, dateien INTEGER NOT NULL, bytes INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS versionen_seite ON versionen (seite)`,
  `CREATE TABLE IF NOT EXISTS dateien (
     version INTEGER, pfad TEXT, hash TEXT NOT NULL, bytes INTEGER NOT NULL,
     PRIMARY KEY (version, pfad)) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS dateien_hash ON dateien (hash)`,
  `CREATE TABLE IF NOT EXISTS inhalte (hash TEXT PRIMARY KEY, bytes INTEGER NOT NULL, erstellt INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS brocken (hash TEXT, nr INTEGER, daten BLOB NOT NULL, PRIMARY KEY (hash, nr))`,
  `CREATE TABLE IF NOT EXISTS aufrufe (
     seite INTEGER, tag TEXT, pfad TEXT, anzahl INTEGER NOT NULL, PRIMARY KEY (seite, tag, pfad)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS nachrichten (
     id INTEGER PRIMARY KEY AUTOINCREMENT, seite INTEGER NOT NULL, erstellt INTEGER NOT NULL,
     gelesen INTEGER NOT NULL DEFAULT 0, felder TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS nachrichten_seite ON nachrichten (seite)`,
  `CREATE TABLE IF NOT EXISTS bremse (schluessel TEXT PRIMARY KEY, anzahl INTEGER NOT NULL, bis INTEGER NOT NULL) WITHOUT ROWID`,
];

export class Speicher {
  constructor(db) {
    this.db = db;
    for (const s of SCHEMA) db.alle(s);
    this.geheimnis = this.eins(`SELECT wert FROM einstellungen WHERE name='geheimnis'`)?.wert;
    if (!this.geheimnis) {
      this.geheimnis = zufall(32);
      db.alle(`INSERT INTO einstellungen VALUES ('geheimnis', ?)`, this.geheimnis);
    }
  }
  eins(sql, ...werte) {
    return this.db.alle(sql, ...werte)[0];
  }

  // ---------- Inhalte ----------
  // Jede Datei liegt unter ihrem Fingerabdruck. Dieselbe Datei in zehn
  // Versionen belegt deshalb nur einmal Platz.
  inhaltAblegen(hash, daten) {
    this.db.zusammen(() => {
      const da = this.eins(`SELECT 1 AS ja FROM inhalte WHERE hash=?`, hash);
      if (da) {
        this.db.alle(`UPDATE inhalte SET erstellt=? WHERE hash=?`, Date.now(), hash);
        return;
      }
      this.db.alle(`INSERT INTO inhalte VALUES (?,?,?)`, hash, daten.byteLength, Date.now());
      for (let nr = 0; nr * BROCKEN < daten.byteLength; nr++)
        this.db.alle(`INSERT INTO brocken VALUES (?,?,?)`, hash, nr, daten.slice(nr * BROCKEN, (nr + 1) * BROCKEN));
    });
  }
  inhalt(hash) {
    return this.eins(`SELECT hash, bytes FROM inhalte WHERE hash=?`, hash);
  }
  // Liefert die Bytes von..bis (einschließlich) als Strom, Stück für Stück.
  strom(hash, von, bis) {
    let pos = von;
    return new ReadableStream({
      pull: (c) => {
        if (pos > bis) return c.close();
        const nr = Math.floor(pos / BROCKEN);
        const zeile = this.eins(`SELECT daten FROM brocken WHERE hash=? AND nr=?`, hash, nr);
        if (!zeile) return c.error(new Error("Inhalt fehlt"));
        const start = nr * BROCKEN;
        const stueck = new Uint8Array(zeile.daten).subarray(pos - start, bis + 1 - start);
        pos += stueck.byteLength;
        c.enqueue(stueck);
        if (pos > bis) c.close();
      },
    });
  }
  async text(hash, bytes) {
    return bytes ? new Response(this.strom(hash, 0, bytes - 1)).text() : "";
  }
  aufraeumen() {
    // Eine Stunde Schonfrist: Gerade Hochgeladenes gehört noch zu keiner Version.
    const alt = this.db.alle(
      `SELECT hash FROM inhalte WHERE erstellt < ? AND NOT EXISTS (SELECT 1 FROM dateien WHERE dateien.hash = inhalte.hash)`,
      Date.now() - STUNDE,
    );
    for (const { hash } of alt)
      this.db.zusammen(() => {
        this.db.alle(`DELETE FROM brocken WHERE hash=?`, hash);
        this.db.alle(`DELETE FROM inhalte WHERE hash=?`, hash);
      });
    this.db.alle(`DELETE FROM bremse WHERE bis < ?`, Date.now());
  }
  belegt() {
    return this.eins(`SELECT COALESCE(SUM(bytes),0) AS n FROM inhalte`).n;
  }

  // ---------- Seiten ----------
  seite(id) {
    return this.eins(`SELECT * FROM seiten WHERE id=?`, id);
  }
  seiteNachName(name) {
    return this.eins(`SELECT * FROM seiten WHERE name=?`, name);
  }
  seiteNachDomain(domain) {
    return this.eins(`SELECT * FROM seiten WHERE domain=?`, domain);
  }
  seiten() {
    return this.db.alle(
      `SELECT s.*, v.dateien, v.bytes,
         (SELECT COALESCE(SUM(anzahl),0) FROM aufrufe a WHERE a.seite=s.id AND a.tag>=?) AS woche,
         (SELECT COUNT(*) FROM nachrichten n WHERE n.seite=s.id AND n.gelesen=0) AS neu
       FROM seiten s LEFT JOIN versionen v ON v.id=s.version ORDER BY s.geaendert DESC`,
      tag(Date.now() - 6 * 24 * STUNDE),
    );
  }
  seiteAnlegen(name) {
    const jetzt = Date.now();
    return this.eins(`INSERT INTO seiten (name, erstellt, geaendert) VALUES (?,?,?) RETURNING *`, name, jetzt, jetzt);
  }
  seiteAendern(id, felder) {
    for (const [feld, wert] of Object.entries(felder)) {
      if (!["name", "domain", "passwort", "pause", "spa", "ablauf"].includes(feld)) throw new Error(feld);
      this.db.alle(`UPDATE seiten SET ${feld}=? WHERE id=?`, wert, id);
    }
  }
  seiteLoeschen(id) {
    this.db.zusammen(() => {
      this.db.alle(`DELETE FROM dateien WHERE version IN (SELECT id FROM versionen WHERE seite=?)`, id);
      for (const t of ["versionen", "aufrufe", "nachrichten"]) this.db.alle(`DELETE FROM ${t} WHERE seite=?`, id);
      this.db.alle(`DELETE FROM seiten WHERE id=?`, id);
    });
    this.aufraeumen();
  }

  // ---------- Versionen ----------
  veroeffentlichen(seite, dateien, notiz) {
    const jetzt = Date.now();
    this.db.zusammen(() => {
      const bytes = dateien.reduce((s, d) => s + d.bytes, 0);
      const { id } = this.eins(
        `INSERT INTO versionen (seite, erstellt, notiz, dateien, bytes) VALUES (?,?,?,?,?) RETURNING id`,
        seite, jetzt, notiz, dateien.length, bytes,
      );
      for (const d of dateien) this.db.alle(`INSERT INTO dateien VALUES (?,?,?,?)`, id, d.pfad, d.hash, d.bytes);
      this.db.alle(`UPDATE seiten SET version=?, geaendert=? WHERE id=?`, id, jetzt, seite);
      const alte = this.db.alle(`SELECT id FROM versionen WHERE seite=? ORDER BY id DESC LIMIT -1 OFFSET ?`, seite, VERSIONEN);
      for (const v of alte) {
        this.db.alle(`DELETE FROM dateien WHERE version=?`, v.id);
        this.db.alle(`DELETE FROM versionen WHERE id=?`, v.id);
      }
    });
    this.aufraeumen();
  }
  versionen(seite) {
    return this.db.alle(`SELECT id, erstellt, notiz, dateien, bytes FROM versionen WHERE seite=? ORDER BY id DESC`, seite);
  }
  versionWaehlen(seite, version) {
    if (!this.eins(`SELECT 1 AS ja FROM versionen WHERE id=? AND seite=?`, version, seite)) return false;
    this.db.alle(`UPDATE seiten SET version=?, geaendert=? WHERE id=?`, version, Date.now(), seite);
    return true;
  }
  dateien(version) {
    return this.db.alle(`SELECT pfad, hash, bytes FROM dateien WHERE version=? ORDER BY pfad`, version);
  }
  datei(version, pfad) {
    return this.eins(`SELECT pfad, hash, bytes FROM dateien WHERE version=? AND pfad=?`, version, pfad);
  }

  // ---------- Aufrufe ----------
  zaehlen(seite, pfad) {
    this.db.alle(
      `INSERT INTO aufrufe VALUES (?,?,?,1) ON CONFLICT DO UPDATE SET anzahl=anzahl+1`,
      seite, tag(Date.now()), pfad,
    );
  }
  statistik(seite, tage = 30) {
    const heute = Date.now();
    const seit = tag(heute - (tage - 1) * 24 * STUNDE);
    const proTag = new Map(
      this.db.alle(`SELECT tag, SUM(anzahl) AS n FROM aufrufe WHERE seite=? AND tag>=? GROUP BY tag`, seite, seit)
        .map((z) => [z.tag, z.n]),
    );
    const verlauf = [];
    // Mittags rechnen, damit die Zeitumstellung keinen Tag doppelt zählt.
    const mittag = Date.parse(`${tag(heute)}T12:00:00Z`);
    for (let i = tage - 1; i >= 0; i--) {
      const t = new Date(mittag - i * 24 * STUNDE).toISOString().slice(0, 10);
      verlauf.push({ tag: t, anzahl: proTag.get(t) ?? 0 });
    }
    return {
      verlauf,
      gesamt: this.eins(`SELECT COALESCE(SUM(anzahl),0) AS n FROM aufrufe WHERE seite=?`, seite).n,
      beliebt: this.db.alle(
        `SELECT pfad, SUM(anzahl) AS anzahl FROM aufrufe WHERE seite=? AND tag>=? GROUP BY pfad ORDER BY anzahl DESC LIMIT 8`,
        seite, seit,
      ),
    };
  }

  // ---------- Nachrichten ----------
  nachrichtAblegen(seite, felder) {
    this.db.alle(`INSERT INTO nachrichten (seite, erstellt, felder) VALUES (?,?,?)`, seite, Date.now(), JSON.stringify(felder));
  }
  nachrichtenZahl(seite) {
    return this.eins(`SELECT COUNT(*) AS n FROM nachrichten WHERE seite=?`, seite).n;
  }
  nachrichten(seite) {
    return this.db.alle(`SELECT * FROM nachrichten WHERE seite=? ORDER BY id DESC`, seite)
      .map((n) => ({ ...n, felder: JSON.parse(n.felder) }));
  }
  nachrichtenGelesen(seite) {
    this.db.alle(`UPDATE nachrichten SET gelesen=1 WHERE seite=? AND gelesen=0`, seite);
  }
  nachrichtLoeschen(seite, id) {
    this.db.alle(`DELETE FROM nachrichten WHERE seite=? AND id=?`, seite, id);
  }

  // ---------- Bremse gegen Ausprobieren ----------
  gebremst(schluessel, max) {
    const z = this.eins(`SELECT anzahl, bis FROM bremse WHERE schluessel=?`, schluessel);
    return !!z && z.bis > Date.now() && z.anzahl >= max;
  }
  bremsen(schluessel, minuten = 15) {
    const jetzt = Date.now();
    this.db.alle(
      `INSERT INTO bremse VALUES (?,1,?) ON CONFLICT DO UPDATE SET
         anzahl = CASE WHEN bis < ? THEN 1 ELSE anzahl+1 END,
         bis = CASE WHEN bis < ? THEN excluded.bis ELSE bis END`,
      schluessel, jetzt + minuten * 60_000, jetzt, jetzt,
    );
  }
  bremseLoesen(schluessel) {
    this.db.alle(`DELETE FROM bremse WHERE schluessel=?`, schluessel);
  }
}
