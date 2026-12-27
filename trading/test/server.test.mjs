import test from 'node:test';
import assert from 'node:assert';
import worker, { tick } from '../server/worker.js';

const H = 3600000;
const kv = () => {
  const m = new Map();
  return { m, get: async (k, t) => (m.has(k) ? (t === 'json' ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => void m.set(k, v) };
};
// Ersetzt die Kursquelle: steigender Markt, endet bei der Stunde `last`.
function fakePrices(last) {
  globalThis.fetch = async (url) => {
    const u = new URL(url), end = u.searchParams.get('endTime');
    const to = end ? Math.floor(+end / H) * H : last;
    const rows = Array.from({ length: 1000 }, (_, i) => {
      const t = to - (999 - i) * H;
      return [t, '0', '0', '0', String(100 * Math.pow(1.0004, t / H - 480000))];
    });
    return { ok: true, json: async () => rows };
  };
}

test('Worker: erster Lauf legt Depot an, spätere Stunden werden gehandelt, /state liefert den Stand', async () => {
  const env = { STORE: kv(), BUDGET: '20' };
  const t0 = 490000 * H;
  fakePrices(t0);
  await tick(env, t0);
  let s = JSON.parse(env.STORE.m.get('state'));
  assert.strictEqual(s.cash, 20);
  assert.strictEqual(s.trades.length, 0, 'beim Start nichts rückwirkend');

  fakePrices(t0 + 5 * H);
  const r = await tick(env, t0 + 5 * H);
  assert.strictEqual(r.done, 5);
  s = JSON.parse(env.STORE.m.get('state'));
  assert.strictEqual(Object.keys(s.pos).length, 2, 'steigender Markt: zwei Positionen');
  assert.ok(s.cash >= 0);

  assert.strictEqual((await tick(env, t0 + 5 * H)).done, 0, 'gleiche Stunde nicht doppelt');

  const res = await worker.fetch(new Request('https://x/state'), env);
  const body = await res.json();
  assert.strictEqual(body.mode, 'paper');
  assert.strictEqual(body.state.trades.length, 2);
  assert.strictEqual(res.headers.get('access-control-allow-origin'), '*');
});
