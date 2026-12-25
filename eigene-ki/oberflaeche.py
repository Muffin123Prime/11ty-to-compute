"""
Chat-Fenster im Browser, komplett offline.

  python oberflaeche.py
  dann im Browser öffnen: http://127.0.0.1:7860

Der Server hört nur auf deinem eigenen Rechner (127.0.0.1), nicht im Netz.
Es werden keine Dateien aus dem Internet geladen.
"""

import argparse
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import torch

from gemeinsam import MODELLE, bestes_modell, chat_prompt, geraet, modell_laden, tokenizer_laden

SEITE = """<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><title>Meine KI</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { color-scheme: light dark; --rand: #8884; }
  body { font-family: system-ui, sans-serif; max-width: 820px; margin: 0 auto; padding: 1rem;
         display: flex; flex-direction: column; height: 100vh; box-sizing: border-box; }
  h1 { font-size: 1.2rem; margin: 0 0 .5rem; }
  #verlauf { flex: 1; overflow-y: auto; border: 1px solid var(--rand); border-radius: 8px; padding: .75rem; }
  .n { margin: .5rem 0; } .n b { display: block; font-size: .8rem; opacity: .7; }
  .n pre { white-space: pre-wrap; margin: 0; font-family: ui-monospace, monospace; font-size: .9rem; }
  form { display: flex; gap: .5rem; margin-top: .5rem; }
  textarea { flex: 1; min-height: 3.5rem; font: inherit; padding: .5rem; border-radius: 8px; border: 1px solid var(--rand); }
  button { padding: .5rem 1rem; border-radius: 8px; border: 1px solid var(--rand); cursor: pointer; }
  .leiste { display: flex; gap: 1rem; align-items: center; font-size: .85rem; margin-top: .4rem; }
</style></head><body>
<h1>Meine KI <small id="info" style="opacity:.6"></small></h1>
<div id="verlauf"></div>
<form id="f"><textarea id="t" placeholder="Schreib etwas ... (Enter = senden, Shift+Enter = neue Zeile)"></textarea>
<button>Senden</button></form>
<div class="leiste">
  <label>Kreativität <input id="temp" type="range" min="0" max="1.2" step="0.1" value="0.7"></label>
  <label><input id="weiter" type="checkbox"> Weiterschreib-Modus</label>
  <button type="button" id="neu">Neues Gespräch</button>
</div>
<script>
const v = document.getElementById('verlauf'), t = document.getElementById('t');
let gespraech = [];
fetch('/info').then(r => r.json()).then(i => {
  document.getElementById('info').textContent = i.modell + ' · ' + i.parameter + ' Mio. Parameter';
  if (!i.chat) document.getElementById('weiter').checked = true;
});
function nachricht(wer, text) {
  const d = document.createElement('div'); d.className = 'n';
  const b = document.createElement('b'); b.textContent = wer;
  const p = document.createElement('pre'); p.textContent = text;
  d.append(b, p); v.append(d); v.scrollTop = v.scrollHeight; return p;
}
document.getElementById('neu').onclick = () => { gespraech = []; v.innerHTML = ''; };
t.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); f.requestSubmit(); } });
const f = document.getElementById('f');
f.onsubmit = async e => {
  e.preventDefault();
  const text = t.value; if (!text.trim()) return; t.value = '';
  const weiter = document.getElementById('weiter').checked;
  nachricht('Du', text);
  const p = nachricht('KI', weiter ? text : '');
  if (!weiter) gespraech.push(['nutzer', text]);
  const r = await fetch('/antwort', { method: 'POST', body: JSON.stringify({
    verlauf: gespraech, text, weiter, temperatur: +document.getElementById('temp').value }) });
  const leser = r.body.getReader(), dec = new TextDecoder(); let antwort = '';
  while (true) { const { done, value } = await leser.read(); if (done) break;
    antwort += dec.decode(value, { stream: true }); p.textContent = (weiter ? text : '') + antwort;
    v.scrollTop = v.scrollHeight; }
  if (!weiter) gespraech.push(['ki', antwort.trim()]);
};
</script></body></html>"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--modell", default=None)
    ap.add_argument("--port", type=int, default=7860)
    ap.add_argument("--laenge", type=int, default=400)
    args = ap.parse_args()

    dev = geraet()
    pfad = MODELLE / args.modell if args.modell else bestes_modell()
    modell, stand = modell_laden(pfad, dev)
    tok = tokenizer_laden()
    ende = tok.sonder["<|ende|>"]
    sperre = threading.Lock()
    info = {"modell": pfad.name, "parameter": round(modell.anzahl_parameter() / 1e6),
            "chat": stand.get("modus") == "chat"}

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.0"

        def log_message(self, *a):
            pass

        def _senden(self, code, typ, inhalt):
            self.send_response(code)
            self.send_header("Content-Type", typ)
            self.end_headers()
            self.wfile.write(inhalt)

        def do_GET(self):
            if self.path == "/":
                self._senden(200, "text/html; charset=utf-8", SEITE.encode())
            elif self.path == "/info":
                self._senden(200, "application/json", json.dumps(info).encode())
            else:
                self._senden(404, "text/plain", b"nicht gefunden")

        def do_POST(self):
            if self.path != "/antwort":
                return self._senden(404, "text/plain", b"nicht gefunden")
            daten = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
            if daten.get("weiter"):
                ids = tok.kodieren(daten["text"])
            else:
                ids = chat_prompt(tok, [tuple(x) for x in daten["verlauf"]])
            platz = max(modell.k.kontext // 2, modell.k.kontext - args.laenge)
            ids = ids[-platz:]
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.end_headers()
            with sperre:   # immer nur eine Antwort gleichzeitig berechnen
                x = torch.tensor([ids], dtype=torch.long, device=dev)
                neu, gesendet = [], ""
                for t in modell.erzeugen(x, max_neu=args.laenge, temperatur=float(daten.get("temperatur", 0.7)),
                                         stopp_ids={ende}):
                    if t == ende:
                        break
                    neu.append(t)
                    text = tok.dekodieren(neu)
                    if not text.endswith("\ufffd"):
                        try:
                            self.wfile.write(text[len(gesendet):].encode())
                            self.wfile.flush()
                        except BrokenPipeError:
                            return
                        gesendet = text

    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"Modell {pfad.name} geladen. Öffne im Browser: http://127.0.0.1:{args.port}")
    print("Beenden mit Strg+C.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
