// Der Bereich nur für den Admin: alle Leute, alle Seiten, alles, was passiert.
import { ruf } from "./netz.js";
import { aktion, dialog, fragen, groesse, h, kopieren, mal, meldung, teilen, vor, zahl } from "./helfer.js";
import { FARBEN } from "./buehne.js";

const BEREICHE = [["ueberblick", "Überblick"], ["leute", "Leute"], ["seiten", "Alle Seiten"], ["aktivitaet", "Aktivität"]];

const TATEN = {
  neu: () => "ist neu dabei",
  weg: () => "hat das eigene Konto gelöscht",
  seite: (w) => ["hat ", w, " online gestellt"],
  version: (w) => ["hat ", w, " geändert"],
  geloescht: (w) => ["hat ", w, " gelöscht"],
  umbenannt: (w) => ["hat eine Seite umbenannt: ", w],
  "seite-gesperrt": (w) => ["hat die Seite ", w, " gesperrt"],
  "seite-frei": (w) => ["hat die Sperre von ", w, " aufgehoben"],
  gesperrt: (w) => ["hat das Konto ", w, " gesperrt"],
  entsperrt: (w) => ["hat das Konto ", w, " entsperrt"],
  "konto-geloescht": (w) => ["hat das Konto ", w, " gelöscht"],
};
const gesicht = (id, name) => h("span.gesicht", { "aria-hidden": "true", style: `--farbe:${FARBEN[(id ?? 5) % FARBEN.length]}` }, [...name][0].toUpperCase());
const einladungsLink = (code) => `${location.origin}/#/einladung/${code}`;

export async function admin({ bereich, person, karte, zeigen, qr, verlauf, suchfeld }) {
  const daten = await ruf("admin/uebersicht");
  const inhalt = { ueberblick, leute, seiten, aktivitaet }[bereich] ?? ueberblick;
  if (inhalt === ueberblick) bereich = "ueberblick";
  return [h("main",
    h("h1", "Admin"),
    h("nav.reiter", { "aria-label": "Bereiche" }, BEREICHE.map(([k, t]) => h("a", { href: `#/admin/${k}`, "aria-current": k === bereich ? "page" : null }, t))),
    !daten.getrennt && h("p.hinweis", "Achtung: Panel und Seiten teilen sich gerade eine Adresse. Lade so keine fremden Leute ein. Wie du sie trennst, steht in LIESMICH.md."),
    await inhalt())];

  function ueberblick() {
    const zahlen = [
      [zahl(daten.nutzer.length), daten.nutzer.length === 1 ? "Person" : "Leute", "#/admin/leute"],
      [zahl(daten.nutzer.reduce((n, x) => n + x.seiten, 0)), "Seiten", "#/admin/seiten"],
      [groesse(daten.belegt), "Speicher", "#/admin/leute"],
    ];
    return h("div.kacheln",
      einladung(),
      zahlen.map(([z, t, href]) => h("a.kachel.zahl", { href }, h("b", z), h("span", t))),
      h("section.kachel.breit", verlauf(daten.statistik)),
      h("section.kachel.breit", h("div.zeile", h("h2", "Zuletzt passiert"), h("a", { href: "#/admin/aktivitaet" }, "Alles ansehen")), taten(daten.aktivitaet.slice(0, 5))));
  }

  function einladung() {
    const erneuern = aktion(async () => {
      if (daten.einladung && !(await fragen("Neuen Link machen?", "Der alte Einladungslink gilt dann nicht mehr. Wer schon ein Konto hat, behält es.", "Neuer Link"))) return;
      await ruf("admin/einladung", { method: "POST" });
      await zeigen();
    });
    if (!daten.einladung)
      return h("section.kachel.einladung", h("h2", "Hol deine Leute dazu"), h("p", "Du bekommst einen Link. Wer ihn öffnet, legt sich selbst ein Konto an."),
        h("div.reihe", h("button.dunkel", { onclick: erneuern }, "Einladungslink machen")));
    const link = einladungsLink(daten.einladung);
    return h("section.kachel.einladung", h("h2", "Hol deine Leute dazu"), h("p", "Schick ihnen diesen Link. Damit legt sich jeder selbst ein Konto an."),
      h("p.link", link),
      h("div.reihe", h("button.dunkel", { onclick: () => kopieren(link, "Einladung kopiert") }, "Link kopieren"),
        navigator.share && h("button.rand", { onclick: () => teilen(link, "Einladung zu Reinwurf") }, "Teilen"),
        h("button.rand", { onclick: () => dialog("Zum Abscannen", qr(link)) }, "QR-Code"),
        h("button.rand", { onclick: erneuern }, "Neuer Link"),
        h("button.rand", { onclick: aktion(async () => {
          await ruf("admin/einladung", { method: "DELETE" });
          meldung("Einladungslink ist aus");
          await zeigen();
        }) }, "Ausschalten")));
  }

  function leute() {
    const liste = h("ul.leute", daten.nutzer.map((n) => h("li", { "data-name": n.name.toLowerCase() },
      h("button.person", { onclick: () => personDialog(n) }, gesicht(n.id, n.name),
        h("span.wer", h("b", n.name), h("span.leise", n.gesperrt ? h("span.zustand.aus", "Gesperrt") : n.admin ? "Admin" : `zuletzt da: ${n.aktiv ? vor(n.aktiv) : "noch nie"}`)),
        h("span.werte", h("span", mal(n.seiten, "Seite", "Seiten")), h("span", mal(n.aufrufe, "Aufruf", "Aufrufe"))),
        h("span.platz", `${groesse(n.belegt)} von ${groesse(n.limit)}`, h("span.fuellung", h("i", { style: `width:${Math.min(100, (n.belegt / n.limit) * 100)}%` })))))));
    return h("div", h("div.zeile", h("h2", mal(daten.nutzer.length, "Person", "Leute")), daten.nutzer.length > 6 && suchfeld(liste)), liste,
      daten.nutzer.length === 1 && h("p.leise", "Noch bist du allein. Den Einladungslink findest du im Überblick."));
  }

  function personDialog(n) {
    const weg = `admin/nutzer/${n.id}`;
    const tun = (fn, text) => aktion(async () => {
      if ((await fn()) === false) return;
      d.close();
      meldung(text);
      await zeigen();
    });
    const aendern = (daten) => () => ruf(weg, { method: "PATCH", daten });
    const d = dialog(n.name,
      h("p.leise", `Dabei seit ${new Date(n.erstellt).toLocaleDateString("de-DE", { dateStyle: "long" })}, ${mal(n.seiten, "Seite", "Seiten")}, ${groesse(n.belegt)} belegt`),
      h("a.knopf", { href: `#/admin/seiten/${n.id}`, onclick: () => d.close() }, "Seiten ansehen"),
      n.id !== 1 && [
        h("form", { onsubmit: aktion(async (e) => {
          await ruf(weg, { method: "PATCH", daten: { limit: Number(new FormData(e.currentTarget).get("limit")) } });
          d.close();
          meldung("Gespeichert");
          await zeigen();
        }) }, h("label", "Speicherplatz in MB", h("div.reihe.eng", h("input", { name: "limit", type: "number", min: 1, max: 100000, required: true, value: Math.round(n.limit / 1e6) }), h("button", "Speichern")))),
        h("div.reihe",
          h("button", { onclick: aktion(async () => {
            const { code } = await ruf(`${weg}/link`, { method: "POST" });
            const link = `${location.origin}/#/passwort/${code}`;
            d.close();
            dialog("Link für ein neues Passwort", h("p", `Schick ihn nur ${n.name}. Er gilt 24 Stunden und nur einmal.`), h("p.link", link), h("button.voll", { onclick: () => kopieren(link) }, "Link kopieren"));
          }) }, "Passwort vergessen"),
          h("button", { onclick: tun(async () => {
            if (!n.admin && !(await fragen(`${n.name} zum Admin machen?`, "Admins sehen und ändern alles, auch die Seiten aller anderen.", "Zum Admin machen"))) return false;
            await aendern({ admin: !n.admin })();
          }, "Gespeichert") }, n.admin ? "Admin-Rechte nehmen" : "Zum Admin machen")),
        h("div.reihe",
          h("button.gefahr", { onclick: tun(aendern({ gesperrt: !n.gesperrt }), n.gesperrt ? "Konto entsperrt" : "Konto gesperrt, alle Seiten sind offline") }, n.gesperrt ? "Konto entsperren" : "Konto sperren"),
          h("button.gefahr", { onclick: tun(async () => {
            if (!(await fragen(`${n.name} löschen?`, "Das Konto und alle Seiten sind dann für immer weg.", "Endgültig löschen"))) return false;
            await ruf(weg, { method: "DELETE" });
          }, "Konto gelöscht") }, "Konto löschen")),
      ]);
  }

  async function seiten() {
    const alle = (await ruf("seiten?alle=1")).filter((s) => !person || s.besitzer.id === person);
    const wer = person && daten.nutzer.find((n) => n.id === person)?.name;
    const liste = h("ul.seiten", alle.map((s) => karte(s, true)));
    return h("div", h("div.zeile", h("h2", wer ? `Seiten von ${wer}` : mal(alle.length, "Seite", "Seiten")),
      wer ? h("a", { href: "#/admin/seiten" }, "Alle zeigen") : alle.length > 6 && suchfeld(liste)),
      alle.length ? liste : h("p.leise", "Hier gibt es noch keine Seiten."));
  }

  function aktivitaet() {
    return h("section.schmaler", daten.aktivitaet.length ? taten(daten.aktivitaet) : h("p.leise", "Noch ist nichts passiert."));
  }
  function taten(liste) {
    return h("ol.taten", liste.map((a) => {
      const was = a.da ? h("a", { href: `#/seite/${a.seite}` }, a.was) : h("b", a.was);
      return h("li", gesicht(a.nutzer, a.wer), h("p", h("b", a.wer), " ", (TATEN[a.art] ?? (() => a.art))(was)), h("time.leise", vor(a.zeit)));
    }));
  }
}
