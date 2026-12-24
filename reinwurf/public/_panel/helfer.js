// Bausteine für die Oberfläche.

/** h("button.voll", { onclick }, "Text") baut ein Element. Text wird nie als HTML gelesen. */
export function h(was, ...rest) {
  const [tag, ...klassen] = was.split(".");
  const e = document.createElement(tag || "div");
  if (klassen.length) e.className = klassen.join(" ");
  for (const r of rest.flat(Infinity)) {
    if (r === null || r === undefined || r === false) continue;
    if (typeof r === "object" && !(r instanceof Node)) {
      for (const [k, v] of Object.entries(r)) {
        if (v === null || v === undefined || v === false) continue;
        if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
        else if (k in e && k !== "list" && k !== "form" && typeof v !== "object") e[k] = v;
        else e.setAttribute(k, v === true ? "" : v);
      }
    } else e.append(r);
  }
  return e;
}

export function meldung(text, art = "") {
  const e = h(`div.meldung${art ? `.${art}` : ""}`, text);
  const ort = document.getElementById("meldungen");
  ort.append(e);
  // Neu öffnen, damit die Meldung auch über einem offenen Dialog liegt.
  if (ort.matches(":popover-open")) ort.hidePopover();
  ort.showPopover();
  setTimeout(() => e.remove(), art === "fehler" ? 7000 : 3000);
}

// Führt eine Aktion aus, sperrt solange den Knopf und zeigt Fehler an.
export const aktion = (fn) => async (ereignis) => {
  ereignis?.preventDefault?.();
  const el = ereignis?.currentTarget;
  const knopf = el?.tagName === "FORM" ? el.querySelector("button:not([type=button])") : el;
  if (knopf && "disabled" in knopf) knopf.disabled = true;
  try {
    return await fn(ereignis);
  } catch (e) {
    console.error(e);
    meldung(e.message || "Das hat nicht geklappt.", "fehler");
  } finally {
    if (knopf && "disabled" in knopf) knopf.disabled = false;
  }
};

export function dialog(titel, ...inhalt) {
  const d = h("dialog", { "aria-label": titel },
    h("div.dialogkopf", h("h2", titel), h("button.still", { type: "button", onclick: () => d.close(), "aria-label": "Schließen" }, "✕")),
    ...inhalt);
  d.addEventListener("close", () => d.remove());
  d.addEventListener("click", (e) => e.target === d && d.close());
  document.body.append(d);
  d.showModal();
  return d;
}

export const fragen = (titel, text, ja) =>
  new Promise((ok) => {
    const d = dialog(titel, h("p", text), h("div.reihe",
      h("button.gefahr", { onclick: () => (ok(true), d.close()) }, ja),
      h("button", { onclick: () => d.close() }, "Abbrechen")));
    d.addEventListener("close", () => ok(false));
  });

export async function kopieren(text, gesagt = "Link kopiert") {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Ohne https gibt es die Zwischenablage nur über diesen Umweg.
    const t = h("textarea", { value: text, readOnly: true, style: "position:fixed;opacity:0" });
    (document.querySelector("dialog[open]") ?? document.body).append(t);
    t.select();
    document.execCommand("copy");
    t.remove();
  }
  meldung(gesagt);
}

export function groesse(b = 0) {
  if (b < 1000) return `${b} B`;
  const [t, e] = b < 1e6 ? [b / 1e3, "KB"] : b < 1e9 ? [b / 1e6, "MB"] : [b / 1e9, "GB"];
  return `${t.toLocaleString("de-DE", { maximumFractionDigits: t < 10 ? 1 : 0 })} ${e}`;
}
export const zahl = (n) => n.toLocaleString("de-DE");
export const mal = (n, eins, viele) => `${zahl(n)} ${n === 1 ? eins : viele}`;

export const teilen = (url, titel) => navigator.share?.({ url, title: titel }).catch(() => {});

const relativ = new Intl.RelativeTimeFormat("de", { numeric: "auto" });
export function vor(ms) {
  const s = (ms - Date.now()) / 1000;
  for (const [e, l] of [["day", 86400], ["hour", 3600], ["minute", 60]])
    if (Math.abs(s) >= l) return Math.abs(s) > 30 * 86400 ? datum(ms) : relativ.format(Math.round(s / l), e);
  return "gerade eben";
}
export const datum = (ms) => new Date(ms).toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" });
export const zeitpunkt = (ms) => new Date(ms).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });

export function speichernUnter(blob, name) {
  const a = h("a", { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
