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
  // passwort NULL: Es gilt das Startpasswort aus ADMIN_PASSWORT (nur Konto 1).
  `CREATE TABLE IF NOT EXISTS nutzer (
     id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, kennung TEXT NOT NULL UNIQUE, passwort TEXT,
     admin INTEGER NOT NULL DEFAULT 0, gesperrt INTEGER NOT NULL DEFAULT 0, limit_mb INTEGER NOT NULL,
     zuruecksetzen TEXT, erstellt INTEGER NOT NULL, aktiv INTEGER)`,
  `CREATE TABLE IF NOT EXISTS aktivitaet (
     id INTEGER PRIMARY KEY AUTOINCREMENT, zeit INTEGER NOT NULL, nutzer INTEGER, wer TEXT NOT NULL,
     art TEXT NOT NULL, was TEXT NOT NULL, seite INTEGER)`,
  `CREATE TABLE IF NOT EXISTS einstellungen (name TEXT PRIMARY KEY, wert TEXT) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS seiten (
     id INTEGER PRIMARY KEY AUTOINCREMENT, nutzer INTEGER NOT NULL, name TEXT NOT NULL UNIQUE, domain TEXT UNIQUE,
     sperre INTEGER NOT NULL DEFAULT 0, version INTEGER, passwort TEXT, pause INTEGER NOT NULL DEFAULT 0, spa INTEGER NOT NULL DEFAULT 0,
     ablauf INTEGER, erstellt INTEGER NOT NULL, geaendert INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS seiten_nutzer ON seiten (nutzer)`,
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
  // Aufrufe zählt geöffnete Seiten von Menschen, anfragen zählt alles: Bilder, Bots, jede Datei.
  `CREATE TABLE IF NOT EXISTS anfragen (
     seite INTEGER, tag TEXT, anzahl INTEGER NOT NULL, PRIMARY KEY (seite, tag)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS nachrichten (
     id INTEGER PRIMARY KEY AUTOINCREMENT, seite INTEGER NOT NULL, erstellt INTEGER NOT NULL,
     gelesen INTEGER NOT NULL DEFAULT 0, felder TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS nachrichten_seite ON nachrichten (seite)`,
  `CREATE TABLE IF NOT EXISTS bremse (schluessel TEXT PRIMARY KEY, anzahl INTEGER NOT NULL, bis INTEGER NOT NULL) WITHOUT ROWID`,
];

// Jede Seite kommt mit ihrem Besitzer. Ist dessen Konto gesperrt, ist auch die Seite weg.
const SEITE = `SELECT s.*, n.name AS besitzer, n.gesperrt AS besitzer_gesperrt FROM seiten s JOIN nutzer n ON n.id=s.nutzer`;
export const LIMIT_MB = 100;
export const kennung = (name) => name.normalize("NFKC").toLowerCase();

export class Speicher {
  constructor(db) {
    this.db = db;
    this.offen = new Map(); // gezählte Anfragen, die noch nicht in der Datenbank stehen
    for (const s of SCHEMA) db.alle(s);
    this.geheimnis = this.eins(`SELECT wert FROM einstellungen WHERE name='geheimnis'`)?.wert;
    if (!this.geheimnis) {
      this.geheimnis = zufall(32);
      db.alle(`INSERT INTO einstellungen VALUES ('geheimnis', ?)`, this.geheimnis);
    }
  }
  einstellung(name, wert) {
    if (wert === undefined) return this.eins(`SELECT wert FROM einstellungen WHERE name=?`, name)?.wert ?? null;
    if (wert === null) this.db.alle(`DELETE FROM einstellungen WHERE name=?`, name);
    else this.db.alle(`INSERT INTO einstellungen VALUES (?,?) ON CONFLICT DO UPDATE SET wert=excluded.wert`, name, wert);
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

  // ---------- Nutzer ----------
  nutzer(id) {
    return this.eins(`SELECT * FROM nutzer WHERE id=?`, id);
  }
  nutzerNachName(name) {
    return this.eins(`SELECT * FROM nutzer WHERE kennung=?`, kennung(name));
  }
  nutzerAnlegen(name, passwort, admin = 0) {
    return this.eins(
      `INSERT INTO nutzer (name, kennung, passwort, admin, limit_mb, erstellt) VALUES (?,?,?,?,?,?) RETURNING *`,
      name, kennung(name), passwort, admin, admin ? 1000 : LIMIT_MB, Date.now(),
    );
  }
  nutzerAendern(id, felder) {
    for (const [feld, wert] of Object.entries(felder)) {
      if (!["name", "kennung", "passwort", "admin", "gesperrt", "limit_mb", "zuruecksetzen", "aktiv"].includes(feld)) throw new Error(feld);
      this.db.alle(`UPDATE nutzer SET ${feld}=? WHERE id=?`, wert, id);
    }
  }
  nutzerZahl() {
    return this.eins(`SELECT COUNT(*) AS n FROM nutzer`).n;
  }
  nutzerListe() {
    const belegt = new Map(
      this.db.alle(`SELECT nutzer, SUM(bytes) AS n FROM (
          SELECT DISTINCT s.nutzer, d.hash, d.bytes FROM dateien d JOIN versionen v ON v.id=d.version JOIN seiten s ON s.id=v.seite
        ) GROUP BY nutzer`).map((z) => [z.nutzer, z.n]),
    );
    return this.db.alle(
      `SELECT n.id, n.name, n.admin, n.gesperrt, n.limit_mb, n.erstellt, n.aktiv,
         (SELECT COUNT(*) FROM seiten s WHERE s.nutzer=n.id) AS seiten,
         (SELECT COALESCE(SUM(a.anzahl),0) FROM aufrufe a JOIN seiten s ON s.id=a.seite WHERE s.nutzer=n.id) AS aufrufe
       FROM nutzer n ORDER BY COALESCE(n.aktiv, n.erstellt) DESC`,
    ).map((n) => ({ ...n, belegt: belegt.get(n.id) ?? 0 }));
  }
  nutzerLoeschen(id) {
    for (const s of this.db.alle(`SELECT id FROM seiten WHERE nutzer=?`, id)) this.seiteLoeschen(s.id);
    this.db.alle(`DELETE FROM nutzer WHERE id=?`, id);
    this.db.alle(`UPDATE aktivitaet SET nutzer=NULL WHERE nutzer=?`, id);
  }
  // Gleiche Dateien in mehreren Versionen zählen nur einmal.
  belegtVon(nutzer, dazu = []) {
    const da = new Map(
      this.db.alle(
        `SELECT DISTINCT d.hash, d.bytes FROM dateien d JOIN versionen v ON v.id=d.version JOIN seiten s ON s.id=v.seite WHERE s.nutzer=?`,
        nutzer,
      ).map((d) => [d.hash, d.bytes]),
    );
    for (const d of dazu) da.set(d.hash, d.bytes);
    return [...da.values()].reduce((a, b) => a + b, 0);
  }

  // ---------- Aktivität ----------
  notieren(nutzer, art, was = "", seite = null) {
    const { id } = this.eins(
      `INSERT INTO aktivitaet (zeit, nutzer, wer, art, was, seite) VALUES (?,?,?,?,?,?) RETURNING id`,
      Date.now(), nutzer.id, nutzer.name, art, was, seite,
    );
    this.db.alle(`DELETE FROM aktivitaet WHERE id <= ?`, id - 500);
  }
  aktivitaet(anzahl = 100) {
    return this.db.alle(
      `SELECT a.*, EXISTS (SELECT 1 FROM seiten s WHERE s.id=a.seite) AS da FROM aktivitaet a ORDER BY id DESC LIMIT ?`, anzahl);
  }

  // ---------- Seiten ----------
  seite(id) {
    return this.eins(`${SEITE} WHERE s.id=?`, id);
  }
  seiteNachName(name) {
    return this.eins(`${SEITE} WHERE s.name=?`, name);
  }
  seiteNachDomain(domain) {
    return this.eins(`${SEITE} WHERE s.domain=?`, domain);
  }
  /** @param nutzer Nummer des Besitzers oder null für alle Seiten */
  seiten(nutzer) {
    this.anfragenSichern();
    return this.db.alle(
      `SELECT s.*, n.name AS besitzer, n.gesperrt AS besitzer_gesperrt, v.dateien, v.bytes,
         (SELECT COALESCE(SUM(anzahl),0) FROM aufrufe a WHERE a.seite=s.id AND a.tag>=?) AS woche,
         (SELECT COALESCE(SUM(anzahl),0) FROM aufrufe a WHERE a.seite=s.id) AS aufrufe,
         (SELECT COALESCE(SUM(anzahl),0) FROM anfragen a WHERE a.seite=s.id) AS anfragen,
         (SELECT COUNT(*) FROM nachrichten n WHERE n.seite=s.id AND n.gelesen=0) AS neu
       FROM seiten s JOIN nutzer n ON n.id=s.nutzer LEFT JOIN versionen v ON v.id=s.version
       WHERE (? IS NULL OR s.nutzer=?) ORDER BY s.geaendert DESC`,
      tag(Date.now() - 6 * 24 * STUNDE), nutzer, nutzer,
    );
  }
  seiteAnlegen(nutzer, name) {
    const jetzt = Date.now();
    return this.eins(`INSERT INTO seiten (nutzer, name, erstellt, geaendert) VALUES (?,?,?,?) RETURNING *`, nutzer, name, jetzt, jetzt);
  }
  seiteAendern(id, felder) {
    for (const [feld, wert] of Object.entries(felder)) {
      if (!["name", "domain", "passwort", "pause", "spa", "ablauf", "sperre"].includes(feld)) throw new Error(feld);
      this.db.alle(`UPDATE seiten SET ${feld}=? WHERE id=?`, wert, id);
    }
  }
  seiteLoeschen(id) {
    this.anfragenSichern();
    this.db.zusammen(() => {
      this.db.alle(`DELETE FROM dateien WHERE version IN (SELECT id FROM versionen WHERE seite=?)`, id);
      for (const t of ["versionen", "aufrufe", "anfragen", "nachrichten"]) this.db.alle(`DELETE FROM ${t} WHERE seite=?`, id);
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
  // Jede Anfrage einzeln zu speichern wäre teuer. Sie werden kurz gesammelt.
  anfrage(seite) {
    const k = `${seite} ${tag(Date.now())}`;
    this.offen.set(k, (this.offen.get(k) ?? 0) + 1);
    if (this.wecker) return;
    this.wecker = setTimeout(() => this.anfragenSichern(), 5000);
    this.wecker.unref?.(); // hält einen eigenen Server nicht am Leben
  }
  anfragenSichern() {
    clearTimeout(this.wecker);
    this.wecker = null;
    const offen = [...this.offen];
    this.offen.clear();
    try {
      for (const [k, n] of offen) {
        const [seite, t] = k.split(" ");
        this.db.alle(
          `INSERT INTO anfragen SELECT id, ?, ? FROM seiten WHERE id=? ON CONFLICT DO UPDATE SET anzahl=anzahl+excluded.anzahl`,
          t, n, Number(seite),
        );
      }
    } catch (e) {
      console.error("Zählen fehlgeschlagen:", e); // etwa Speicher voll: Anzeigen und Löschen müssen trotzdem gehen
    }
  }
  /** Alle Anfragen an alle Seiten zusammen */
  anfragenStatistik() {
    this.anfragenSichern();
    return this.verlauf("anfragen", null);
  }

  /** @param seite Nummer der Seite oder null für alle zusammen */
  statistik(seite, tage = 30) {
    return {
      ...this.verlauf("aufrufe", seite, tage),
      beliebt: this.db.alle(
        `SELECT pfad, SUM(anzahl) AS anzahl FROM aufrufe WHERE seite=? AND tag>=? GROUP BY pfad ORDER BY anzahl DESC LIMIT 8`,
        seite, tag(Date.now() - (tage - 1) * 24 * STUNDE),
      ),
    };
  }
  verlauf(tabelle, seite, tage = 30) {
    const heute = Date.now();
    const seit = tag(heute - (tage - 1) * 24 * STUNDE);
    const proTag = new Map(
      this.db.alle(`SELECT tag, SUM(anzahl) AS n FROM ${tabelle} WHERE (?1 IS NULL OR seite=?1) AND tag>=?2 GROUP BY tag`, seite, seit)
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
      gesamt: this.eins(`SELECT COALESCE(SUM(anzahl),0) AS n FROM ${tabelle} WHERE ?1 IS NULL OR seite=?1`, seite).n,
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
  /** Die neuesten Nachrichten aller Seiten, für den Admin */
  alleNachrichten(anzahl = 200) {
    return this.db.alle(`SELECT n.*, s.name FROM nachrichten n JOIN seiten s ON s.id=n.seite ORDER BY n.id DESC LIMIT ?`, anzahl)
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
  bremsen(schluessel, minuten = 15, menge = 1) {
    const jetzt = Date.now();
    this.db.alle(
      `INSERT INTO bremse VALUES (?,?,?) ON CONFLICT DO UPDATE SET
         anzahl = CASE WHEN bis < ? THEN excluded.anzahl ELSE anzahl+excluded.anzahl END,
         bis = CASE WHEN bis < ? THEN excluded.bis ELSE bis END`,
      schluessel, menge, jetzt + minuten * 60_000, jetzt, jetzt,
    );
  }
  bremseLoesen(schluessel) {
    this.db.alle(`DELETE FROM bremse WHERE schluessel=?`, schluessel);
  }
}
