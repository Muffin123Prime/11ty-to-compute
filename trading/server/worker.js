/*
 * Krypto-Bot als Cloudflare Worker: läuft jede Stunde von selbst, auch wenn
 * kein Gerät an ist. Handelt mit derselben Logik wie die Seite (../bot.js)
 * und legt den Stand in KV ab. Die Seite liest ihn über GET /state.
 *
 * Noch Probebetrieb: Es werden keine Orders an eine Börse geschickt.
 */
import Bot from '../bot.js';

const COINS = ['BTC', 'ETH', 'SOL', 'XRP', 'ADA', 'LINK', 'DOGE'];
const SOURCE = 'https://data-api.binance.vision/api/v3/klines';

async function page(sym, endTime) {
  const url = `${SOURCE}?symbol=${sym}EUR&interval=1h&limit=1000` + (endTime ? `&endTime=${endTime}` : '');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${sym}: HTTP ${res.status}`);
  return (await res.json()).map((r) => ({ t: +r[0], c: +r[4] }));
}

// Rund 83 Tage Stundenkerzen je Coin; die laufende (letzte) Kerze ist noch offen.
async function loadAll() {
  const out = {};
  await Promise.all(COINS.map(async (sym) => {
    try {
      const recent = await page(sym);
      if (recent.length < 2) return;
      out[sym] = (await page(sym, recent[0].t - 1)).concat(recent);
    } catch (e) { /* Coin fällt für diese Runde aus */ }
  }));
  if (!Object.keys(out).length) throw new Error('Keine Kurse erreichbar');
  return out;
}

export async function tick(env, now = Date.now()) {
  const full = await loadAll();
  const closed = {}, live = {};
  let newest = 0;
  for (const sym in full) {
    const k = full[sym];
    live[sym] = k[k.length - 1].c;
    closed[sym] = k.slice(0, -1);
    newest = Math.max(newest, closed[sym][closed[sym].length - 1].t);
  }
  let state = await env.STORE.get('state', 'json');
  if (!state) {
    state = Bot.newState(Number(env.BUDGET) || 20, now);
    state.lastT = newest;          // ab jetzt handeln, nichts rückwirkend
  }
  const done = Bot.run(state, closed);
  for (const sym in state.pos) if (live[sym] != null) state.pos[sym].last = live[sym];
  await env.STORE.put('state', JSON.stringify(state));
  await env.STORE.put('meta', JSON.stringify({ updatedAt: now, mode: 'paper' }));
  return { done, trades: state.trades.length };
}

const cors = { 'access-control-allow-origin': '*', 'cache-control': 'no-store' };

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(tick(env));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/state') {
      const [state, meta] = await Promise.all([env.STORE.get('state', 'json'), env.STORE.get('meta', 'json')]);
      if (!state) return Response.json({ error: 'Der Bot ist noch nicht gelaufen.' }, { status: 404, headers: cors });
      return Response.json({ state, ...meta }, { headers: cors });
    }
    return new Response('Krypto-Bot', { headers: cors });
  }
};
