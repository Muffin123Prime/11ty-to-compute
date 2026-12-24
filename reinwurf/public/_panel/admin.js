// Der Bereich nur für den Admin: alle Leute, alle Seiten, alles, was passiert.
import { ruf, sitzung } from "./netz.js";
import { aktion, dialog, fragen, groesse, h, kopieren, mal, meldung, teilen, vor, zahl } from "./helfer.js";

const BEREICHE = [["ueberblick", "Überblick"], ["seiten", "Websites"], ["leute", "Nutzer"], ["anfragen", "Anfragen"], ["nachrichten", "Nachrichten"], ["aktivitaet", "Aktivität"]];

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
const gesicht = (name) => h("span.gesicht", { "aria-hidden": "true" }, [...name][0].toUpperCase());
const ANFRAGE = ["Anfrage", "Anfragen"];
const einladungsLink = (code) => `${location.origin}/#/einladung/${code}`;

export async function admin({ bereich, person, zeigen, qr, verlauf, suchfeld, zustand }) {
  const daten = await ruf("admin/uebersicht");
  const inhalt = { ueberblick, leute, seiten, anfragen, nachrichten, aktivitaet }[bereich] ?? ueberblick;
  if (inhalt === ueberblick) bereich = "ueberblick";
  return [h("main",
    h("h1", "Admin"),
    h("nav.reiter", { "aria-label": "Bereiche" }, BEREICHE.map(([k, t]) => h("a", { href: `#/admin/${k}`, "aria-current": k === bereich ? "page" : null }, t))),
    !daten.getrennt && h("p.hinweis", "Achtung: Panel und Seiten teilen sich gerade eine Adresse. Lade so keine fremden Leute ein. Wie du sie trennst, steht in LIESMICH.md."),
    await inhalt())];

  function ueberblick() {
    const nutzer = daten.nutzer;
    const zahlen = [
      [zahl(nutzer.reduce((n, x) => n + x.seiten, 0)), "Websites", "#/admin/seiten"],
      [zahl(nutzer.length), "Nutzer", "#/admin/leute"],
      [zahl(daten.anfragen.verlauf.at(-1).anzahl), "Anfragen heute", "#/admin/anfragen"],
      [zahl(daten.anfragen.gesamt), "Anfragen insgesamt", "#/admin/anfragen"],
      [zahl(daten.statistik.gesamt), "Seitenaufrufe", "#/admin/anfragen"],
      [groesse(daten.belegt), "Speicher", "#/admin/leute"],
    ];
    return h("div.kacheln",
      zahlen.map(([z, t, href]) => h("a.kachel.zahl", { href }, h("b", z), h("span", t))),
      h("section.kachel.breit", verlauf(daten.anfragen, ANFRAGE)),
      h("section.kachel.breit", h("div.zeile", h("h2", "Zuletzt passiert"), h("a", { href: "#/admin/aktivitaet" }, "Alles ansehen")), taten(daten.aktivitaet.slice(0, 5))),
      tuer(), adminLink(), !daten.offen && einladung());
  }

  function tuer() {
    return h("section.kachel.breit", h("h2", daten.offen ? "Registrierung ist offen" : "Registrierung ist zu"),
      h("p.leise", daten.offen ? "Jeder, der die Adresse kennt, kann sich ein Konto anlegen." : "Neue Konten gehen nur mit Einladungslink."),
      h("div.reihe", h("button", { onclick: aktion(async () => {
        await ruf("admin/registrierung", { method: "POST", daten: { offen: !daten.offen } });
        meldung(daten.offen ? "Registrierung geschlossen" : "Registrierung geöffnet");
        await zeigen();
      }) }, daten.offen ? "Schließen" : "Öffnen")));
  }

  function adminLink() {
    return h("section.kachel.breit", h("h2", "Dein Admin-Link"),
      h("p.leise", "Wer ihn hat, ist ohne Passwort Admin. Ist er in falsche Hände geraten, mach einen neuen: Der alte gilt dann nicht mehr und alle anderen Admin-Geräte sind abgemeldet."),
      h("div.reihe", h("button", { onclick: aktion(async () => {
        if (!(await fragen("Neuen Admin-Link machen?", "Der alte Link funktioniert danach nicht mehr. Speichere dir den neuen gleich ab, er wird nur einmal gezeigt.", "Neuer Link"))) return;
        const { code } = await sitzung("admin/adminlink", {});
        const link = `${location.origin}/#/chef/${code}`;
        dialog("Dein neuer Admin-Link", h("p", "Speichere ihn als Lesezeichen und gib ihn niemandem."), h("p.link", link), h("button.voll", { onclick: () => kopieren(link) }, "Link kopieren"));
      }) }, "Neuen Link machen")));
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
      h("button.person", { onclick: () => personDialog(n) }, gesicht(n.name),
        h("span.wer", h("b", n.name), h("span.leise", n.gesperrt ? h("span.zustand.aus", "Gesperrt") : n.admin ? "Admin" : `zuletzt da: ${n.aktiv ? vor(n.aktiv) : "noch nie"}`)),
        h("span.werte", h("span", mal(n.seiten, "Seite", "Seiten")), h("span", mal(n.aufrufe, "Aufruf", "Aufrufe"))),
        h("span.platz", `${groesse(n.belegt)} von ${groesse(n.limit)}`, h("span.fuellung", h("i", { style: `width:${Math.min(100, (n.belegt / n.limit) * 100)}%` })))))));
    return h("div", h("div.zeile", h("h2", mal(daten.nutzer.length, "Nutzer", "Nutzer")), daten.nutzer.length > 6 && suchfeld(liste)), liste,
      daten.nutzer.length === 1 && h("p.leise", "Noch bist du allein. Schick anderen einfach die Adresse dieser Seite."));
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

  // Zeile für Zeile alle Websites, mit den Knöpfen zum Eingreifen gleich daneben.
  async function seiten() {
    const alle = (await ruf("seiten?alle=1")).filter((s) => !person || s.besitzer.id === person);
    const wer = person && daten.nutzer.find((n) => n.id === person)?.name;
    const zeilen = h("tbody", alle.map(zeile));
    return h("div", h("div.zeile", h("h2", wer ? `Websites von ${wer}` : mal(alle.length, "Website", "Websites")),
      wer ? h("a", { href: "#/admin/seiten" }, "Alle zeigen") : alle.length > 6 && suchfeld(zeilen)),
      alle.length ? tabelle(["Website", "Nutzer", "Status", ">Anfragen", ">Aufrufe", ">Größe", ""], zeilen) : h("p.leise", "Hier gibt es noch keine Websites."));
  }
  function zeile(s) {
    const tun = (fn, text) => aktion(async () => {
      if ((await fn()) === false) return;
      meldung(text);
      await zeigen();
    });
    const weg = `seiten/${s.id}`;
    return h("tr", { "data-name": `${s.name} ${s.besitzer.name}`.toLowerCase() },
      h("td", h("a", { href: `#/seite/${s.id}` }, h("b", s.name)), h("span.leise", `geändert ${vor(s.geaendert)}`)),
      h("td", h("a", { href: `#/admin/seiten/${s.besitzer.id}` }, s.besitzer.name)),
      h("td", zustand(s)),
      h("td.z", zahl(s.anfragen)), h("td.z", zahl(s.aufrufe)), h("td.z", groesse(s.bytes ?? 0)),
      h("td", h("div.reihe",
        h("a.knopf", { href: s.url, target: "_blank", rel: "noopener noreferrer", "aria-label": `${s.name} öffnen` }, "Öffnen"),
        s.besitzer.gesperrt
          ? h("button", { disabled: true, title: "Das Konto ist gesperrt" }, "Konto gesperrt")
          : h("button", { "aria-label": `${s.name} ${s.sperre ? "wieder online nehmen" : "runternehmen"}`, onclick: tun(() => ruf(weg, { method: "PATCH", daten: { sperre: !s.sperre } }), s.sperre ? "Sperre aufgehoben" : "Website ist offline") }, s.sperre ? "Wieder online" : "Runternehmen"),
        h("button.gefahr", { "aria-label": `${s.name} löschen`, onclick: tun(async () => {
          if (!(await fragen(`„${s.name}“ löschen?`, "Die Website ist dann mit allen Versionen und Nachrichten für immer weg.", "Endgültig löschen"))) return false;
          await ruf(weg, { method: "DELETE" });
        }, "Website gelöscht") }, "Löschen"))));
  }
  // Überschriften mit ">" stehen rechtsbündig über Zahlen.
  function tabelle(kopf, zeilen) {
    // Am Handy steht jede Zeile als eigener Block da, die Überschrift dann vor dem Wert.
    for (const z of zeilen.children) [...z.children].forEach((td, i) => (td.dataset.titel = kopf[i].replace(">", "")));
    return h("div.tabelle", { tabindex: "0", role: "region", "aria-label": "Tabelle" },
    h("table", h("thead", h("tr", kopf.map((t) => (t[0] === ">" ? h("th.z", t.slice(1)) : h("th", t))))), zeilen));
  }

  async function anfragen() {
    const alle = (await ruf("seiten?alle=1")).sort((a, b) => b.anfragen - a.anfragen);
    return h("div",
      h("p.hinweis", "Anfragen zählt alles, was von den Websites geladen wurde, auch Bilder und Bots. Aufrufe zählt nur Seiten, die ein Mensch geöffnet hat."),
      h("div.kacheln", h("section.kachel.breit", verlauf(daten.anfragen, ANFRAGE)), h("section.kachel.breit", verlauf(daten.statistik))),
      alle.length > 0 && tabelle(["Website", "Nutzer", ">Anfragen", ">Aufrufe", ">Aufrufe in 7 Tagen"], h("tbody", alle.map((s) => h("tr",
        h("td", h("a", { href: `#/seite/${s.id}` }, h("b", s.name))), h("td", s.besitzer.name),
        h("td.z", zahl(s.anfragen)), h("td.z", zahl(s.aufrufe)), h("td.z", zahl(s.woche)))))));
  }

  async function nachrichten() {
    const liste = await ruf("admin/nachrichten");
    if (!liste.length) return h("p.leise", "Noch hat niemand ein Formular abgeschickt.");
    return h("section.schmaler", h("p.leise", "Was Besucher über Formulare auf den Websites abgeschickt haben, die neuesten 200."),
      h("ul.liste", liste.map((n) => {
        const eintrag = h("li.nachricht", h("div",
          h("span.leise", h("a", { href: `#/seite/${n.seite}/nachrichten` }, n.name), `, ${vor(n.erstellt)}`),
          h("dl", Object.entries(n.felder).map(([k, v]) => [h("dt", k), h("dd", v || "–")]))),
          h("button.still", { onclick: aktion(async () => {
            if (!(await fragen("Nachricht löschen?", "Das lässt sich nicht rückgängig machen.", "Löschen"))) return;
            await ruf(`seiten/${n.seite}/nachrichten/${n.id}`, { method: "DELETE" });
            eintrag.remove();
          }) }, "Löschen"));
        return eintrag;
      })));
  }

  function aktivitaet() {
    return h("section.schmaler", daten.aktivitaet.length ? taten(daten.aktivitaet) : h("p.leise", "Noch ist nichts passiert."));
  }
  function taten(liste) {
    return h("ol.taten", liste.map((a) => {
      const was = a.da ? h("a", { href: `#/seite/${a.seite}` }, a.was) : h("b", a.was);
      return h("li", gesicht(a.wer), h("p", h("b", a.wer), " ", (TATEN[a.art] ?? (() => a.art))(was)), h("time.leise", vor(a.zeit)));
    }));
  }
}
