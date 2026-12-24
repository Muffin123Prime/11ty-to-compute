// Dateien direkt im Browser bearbeiten. Speichern legt eine neue Version an.
import { hochladen, inhaltHolen, ruf } from "./netz.js";
import { aktion, dialog, fragen, groesse, h, meldung } from "./helfer.js";

const TEXT = /\.(html?|css|m?js|json|txt|md|svg|xml|csv|webmanifest|map)$/i;
const BILD = /\.(png|jpe?g|gif|webp|avif|ico|svg)$/i;

export function editor(s, vorschau) {
  let version = s.version;
  const alt = s.dateiliste.map((d) => ({ ...d })); // { pfad, hash, bytes }
  let dateien = alt;
  const entwuerfe = new Map(); // pfad -> geänderter Text oder neue Datei (Blob)
  let geaendert = false;
  let offen = null;
  let ladung = 0;

  const liste = h("ul.baum");
  const flaeche = h("div.flaeche");
  const speichernKnopf = h("button.voll", { disabled: true, onclick: aktion(speichern) }, "Speichern");
  const rahmen = h("div.schaufenster", vorschau(s));

  const merken = () => {
    geaendert = true;
    speichernKnopf.disabled = false;
  };

  function listeZeigen() {
    liste.replaceChildren(...dateien.map((d) => h("li", h("button", {
      "aria-current": d.pfad === offen ? "true" : null, onclick: () => oeffnen(d.pfad),
    }, d.pfad, entwuerfe.has(d.pfad) && h("b", { title: "Noch nicht gespeichert" }, " •")))));
  }

  const lesen = async (d) => {
    const entwurf = entwuerfe.get(d.pfad);
    if (typeof entwurf === "string") return entwurf;
    return new TextDecoder().decode(entwurf ? await entwurf.arrayBuffer() : await inhaltHolen(d.hash));
  };

  async function oeffnen(pfad) {
    offen = pfad;
    listeZeigen();
    const d = dateien.find((x) => x.pfad === pfad);
    if (!d) return flaeche.replaceChildren(h("p.leise", "Wähl eine Datei aus."));
    const nr = ++ladung;
    const kopf = h("div.zeile", h("b.pfad", pfad), h("div.reihe",
      h("button.still", { onclick: () => umbenennen(d) }, "Umbenennen"),
      h("button.still", { onclick: aktion(() => entfernen(d)) }, "Entfernen")));
    try {
      if (TEXT.test(pfad) && d.bytes < 2e6) {
        const inhalt = await lesen(d);
        if (nr !== ladung) return;
        const feld = h("textarea.code", { value: inhalt, spellcheck: false, autocapitalize: "none", "aria-label": `Inhalt von ${pfad}`, wrap: "off",
          oninput: () => {
            const neu = !entwuerfe.has(pfad);
            entwuerfe.set(pfad, feld.value);
            merken();
            if (neu) listeZeigen();
          },
          onkeydown: (e) => {
            if (e.key === "Tab" && !e.shiftKey && !e.ctrlKey && !e.altKey) {
              e.preventDefault();
              // insertText statt value=, damit Strg+Z weiter funktioniert.
              document.execCommand("insertText", false, "  ");
            }
          } });
        flaeche.replaceChildren(kopf, feld, h("p.leise", "Strg+S speichert. Tab rückt ein, mit Esc und dann Tab kommst du aus dem Feld heraus."));
        // Nach Esc soll Tab wieder normal weiterspringen, sonst hängt man per Tastatur fest.
        feld.addEventListener("keydown", (e) => e.key === "Escape" && speichernKnopf.focus());
      } else if (BILD.test(pfad)) {
        const blob = entwuerfe.get(pfad) ?? new Blob([await inhaltHolen(d.hash)]);
        if (nr !== ladung) return;
        const leser = new FileReader();
        leser.onload = () => nr === ladung && flaeche.replaceChildren(kopf, h("img.gross", { src: leser.result, alt: pfad }), h("p.leise", groesse(d.bytes)));
        leser.readAsDataURL(blob);
      } else flaeche.replaceChildren(kopf, h("p.leise", `Diese Datei (${groesse(d.bytes)}) lässt sich hier nicht bearbeiten.`));
    } catch (e) {
      if (nr === ladung) flaeche.replaceChildren(kopf, h("p", e.message));
    }
  }

  const sortiert = (l) => l.sort((a, b) => a.pfad.localeCompare(b.pfad));

  async function entfernen(d) {
    if (!(await fragen(`„${d.pfad}“ entfernen?`, "Die Datei verschwindet beim nächsten Speichern. In älteren Versionen bleibt sie erhalten.", "Entfernen"))) return;
    dateien = dateien.filter((x) => x !== d);
    entwuerfe.delete(d.pfad);
    merken();
    oeffnen(dateien[0]?.pfad);
  }

  function pfadFragen(titel, wert, knopf, fertig) {
    const feld = h("input", { value: wert, required: true, autocapitalize: "none", spellcheck: false, maxLength: 300 });
    const d = dialog(titel, h("form", { onsubmit: aktion(async () => {
      const pfad = feld.value.trim().normalize("NFC").replace(/^\/+/, "");
      if (!pfad || pfad.endsWith("/") || pfad.split("/").some((t) => !t || t === "." || t === "..")) throw new Error("Dieser Dateiname geht nicht.");
      if (pfad !== wert && dateien.some((x) => x.pfad === pfad)) throw new Error("Eine Datei mit diesem Namen gibt es schon.");
      d.close();
      fertig(pfad);
    }) }, h("label", "Dateiname", feld), h("button.voll", knopf)));
    feld.select();
  }

  function umbenennen(d) {
    pfadFragen("Datei umbenennen", d.pfad, "Umbenennen", (pfad) => {
      if (pfad === d.pfad) return;
      if (entwuerfe.has(d.pfad)) {
        entwuerfe.set(pfad, entwuerfe.get(d.pfad));
        entwuerfe.delete(d.pfad);
      }
      dateien = sortiert(dateien.map((x) => (x === d ? { ...d, pfad } : x)));
      merken();
      oeffnen(pfad);
    });
  }

  function neueDatei() {
    pfadFragen("Neue Datei", "neue-seite.html", "Anlegen", (pfad) => {
      dateien = sortiert([...dateien, { pfad, bytes: 0 }]);
      entwuerfe.set(pfad, "");
      merken();
      oeffnen(pfad);
    });
  }

  const auswahl = h("input", { type: "file", multiple: true, hidden: true, onchange: () => {
    for (const f of auswahl.files) {
      dateien = [...dateien.filter((x) => x.pfad !== f.name), { pfad: f.name, bytes: f.size }];
      entwuerfe.set(f.name, f);
    }
    const erste = auswahl.files[0]?.name;
    auswahl.value = "";
    if (!erste) return;
    sortiert(dateien);
    merken();
    oeffnen(erste);
  } });

  async function speichern() {
    if (!geaendert) return;
    if (!dateien.length) throw new Error("Eine Seite braucht mindestens eine Datei.");
    speichernKnopf.disabled = true;
    // Stand festhalten: Wer während des Speicherns weitertippt, verliert nichts.
    const stand = new Map(entwuerfe);
    const jetzt = dateien;
    geaendert = false;
    try {
      const neu = await hochladen([...stand].map(([pfad, inhalt]) => ({ pfad, blob: inhalt instanceof Blob ? inhalt : new Blob([inhalt]) })));
      const hash = new Map(neu.map((d) => [d.pfad, d.hash]));
      const paket = jetzt.map((d) => ({ pfad: d.pfad, hash: hash.get(d.pfad) ?? d.hash }));
      const antwort = await ruf(`seiten/${s.id}/versionen`, { method: "POST", daten: {
        dateien: paket, basis: version, notiz: stand.size === 1 ? `${[...stand.keys()][0]} geändert` : "Bearbeitet",
      } });
      version = antwort.version;
      for (const [pfad, inhalt] of stand) if (entwuerfe.get(pfad) === inhalt) entwuerfe.delete(pfad);
      const gespeichert = new Map(antwort.dateiliste.map((d) => [d.pfad, d]));
      dateien = dateien.map((d) => (gespeichert.has(d.pfad) ? { ...gespeichert.get(d.pfad) } : d));
      listeZeigen();
      rahmen.replaceChildren(vorschau({ ...s, version }));
      meldung("Gespeichert und online");
    } catch (e) {
      geaendert = true;
      throw e;
    } finally {
      // aktion() schaltet den Knopf wieder frei, deshalb erst danach nachziehen.
      queueMicrotask(() => setTimeout(() => (speichernKnopf.disabled = !geaendert)));
    }
  }

  const element = h("div.editor", { onkeydown: (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (!speichernKnopf.disabled) speichernKnopf.click();
    }
  } },
    h("div.werkzeuge", speichernKnopf, h("button", { onclick: neueDatei }, "Neue Datei"), h("button", { onclick: () => auswahl.click() }, "Datei dazulegen"), auswahl),
    h("div.arbeit", h("nav", { "aria-label": "Dateien" }, liste), flaeche),
    h("section", h("h2", "Vorschau"), h("p.leise", "Zeigt den gespeicherten Stand."), rahmen));

  oeffnen((dateien.find((d) => d.pfad === "index.html") ?? dateien[0])?.pfad);
  return { element, ungespeichert: () => geaendert };
}
