const test = require('node:test');
const assert = require('node:assert');
const Bot = require('../bot.js');

const H = Bot.HOUR;
const series = (closes, t0 = 0) => closes.map((c, i) => ({ t: t0 + i * H, c }));
const ramp = (n, from, stepPct) => Array.from({ length: n }, (_, i) => from * Math.pow(1 + stepPct, i));
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('ema eines konstanten Verlaufs bleibt konstant', () => {
  assert.deepStrictEqual(Bot.ema([5, 5, 5, 5], 3), [5, 5, 5, 5]);
});

test('kauft im Aufwärtstrend, nie mit mehr Geld als vorhanden', () => {
  // Leichtes Zickzack nach oben, damit der RSI nicht bei 100 klebt.
  const closes = Array.from({ length: 1400 }, (_, i) => 100 * Math.pow(1.002, i) * (i % 2 ? 1.004 : 0.996));
  const st = Bot.newState(20, 0);
  Bot.run(st, { BTC: series(closes) });
  const buys = st.trades.filter(t => t.side === 'buy');
  assert.ok(buys.length >= 1, 'sollte kaufen');
  assert.ok(st.cash >= -1e-9, 'Bargeld darf nicht negativ werden');
  assert.ok(buys.every(t => t.eur >= Bot.DEFAULTS.minOrder), 'keine Order unter Mindestgröße');
});

test('kauft nicht im Abwärtstrend', () => {
  const st = Bot.newState(20, 0);
  Bot.run(st, { BTC: series(ramp(1400, 100, -0.0005)) });
  assert.strictEqual(st.trades.length, 0);
  near(st.cash, 20);
});

test('Stop-Loss verkauft unter der Verlustgrenze und zieht Gebühren ab', () => {
  const cfg = Bot.DEFAULTS;
  const st = Bot.newState(20, 0);
  const up = { price: 100, fast: 101, slow: 99 };
  Bot.step(st, { BTC: up }, H, { ...cfg, maxPos: 1 });
  assert.ok(st.pos.BTC);
  near(st.cash, 0);
  near(st.pos.BTC.qty, 20 * (1 - cfg.fee) / 100);

  Bot.step(st, { BTC: { price: 91, fast: 101, slow: 99 } }, 2 * H, { ...cfg, maxPos: 1 });
  assert.ok(!st.pos.BTC);
  const s = st.trades[1];
  assert.strictEqual(s.reason, 'stop');
  near(st.cash, 20 * (1 - cfg.fee) * 0.91 * (1 - cfg.fee));
  assert.ok(s.pnl < 0);
});

test('nach einem Verkauf wird derselbe Coin erst nach der Pause wieder gekauft', () => {
  const cfg = { ...Bot.DEFAULTS, maxPos: 1 };
  const st = Bot.newState(20, 0);
  const up = { price: 100, fast: 101, slow: 99 };
  Bot.step(st, { BTC: up }, H, cfg);
  Bot.step(st, { BTC: { ...up, price: 90 } }, 2 * H, cfg);
  Bot.step(st, { BTC: up }, 3 * H, cfg);
  assert.ok(!st.pos.BTC, 'noch in der Pause');
  Bot.step(st, { BTC: up }, 2 * H + cfg.cooldown * H, cfg);
  assert.ok(st.pos.BTC, 'nach der Pause wieder erlaubt');
});

test('verteilt das Budget auf höchstens maxPos Coins', () => {
  const st = Bot.newState(20, 0);
  const snap = {};
  ['A', 'B', 'C', 'D', 'E'].forEach((s, i) => {
    snap[s] = { price: 10, fast: 10.1 + i * 0.1, slow: 9.9 };
  });
  Bot.step(st, snap, H, Bot.DEFAULTS);
  assert.deepStrictEqual(Object.keys(st.pos).sort(), ['D', 'E']);
  near(st.cash, 0);
});

test('run ist nachspielbar: in zwei Etappen gleich wie am Stück', () => {
  const closes = Array.from({ length: 3000 }, (_, i) => 100 + 12 * Math.sin(i / 90) + i * 0.05);
  const a = Bot.newState(20, 0), b = Bot.newState(20, 0);
  Bot.run(a, { X: series(closes) });
  Bot.run(b, { X: series(closes.slice(0, 1900)) });
  Bot.run(b, { X: series(closes) });
  assert.deepStrictEqual(b.trades, a.trades);
  near(Bot.equityOf(a), Bot.equityOf(b));
  assert.strictEqual(Bot.run(b, { X: series(closes) }), 0, 'nichts doppelt verarbeiten');
});

test('Gesamtwert = Bargeld + Positionen, Gebühren sind die einzige Lücke', () => {
  const closes = Array.from({ length: 3000 }, (_, i) => 100 + 12 * Math.sin(i / 90));
  const st = Bot.newState(20, 0);
  Bot.run(st, { X: series(closes) });
  const pnl = st.trades.filter(t => t.side === 'sell').reduce((s, t) => s + t.pnl, 0);
  const open = Object.values(st.pos).reduce((s, p) => s + p.qty * p.last - p.cost, 0);
  near(Bot.equityOf(st), 20 + pnl + open, 1e-9);
});

test('backtest liefert Endwert und Vergleich', () => {
  const closes = Array.from({ length: 3000 }, (_, i) => 100 + 12 * Math.sin(i / 90) + i * 0.05);
  const r = Bot.backtest({ X: series(closes) }, 20);
  assert.ok(r.end > 0 && r.hold > 0 && r.to > r.from);
});

test('schwacher Gesamtmarkt: nichts kaufen, Bestehendes verkaufen', () => {
  const cfg = Bot.DEFAULTS;
  const up = { price: 100, fast: 101, slow: 99 };
  const st = Bot.newState(20, 0);
  Bot.step(st, { ETH: up }, H, cfg, false);
  assert.strictEqual(st.trades.length, 0);
  Bot.step(st, { ETH: up }, 2 * H, cfg, true);
  assert.ok(st.pos.ETH);
  Bot.step(st, { ETH: up }, 3 * H, cfg, false);
  assert.ok(!st.pos.ETH);
  assert.strictEqual(st.trades[1].reason, 'markt');
});

test('run: fällt Bitcoin, wird auch ein steigender Coin nicht gekauft', () => {
  const st = Bot.newState(20, 0);
  Bot.run(st, { BTC: series(ramp(1400, 100, -0.0005)), ETH: series(ramp(1400, 100, 0.0005)) });
  assert.strictEqual(st.trades.length, 0);
});

test('Trendwechsel braucht Abstand: knapp darunter wird nicht verkauft', () => {
  const cfg = Bot.DEFAULTS;
  const st = Bot.newState(20, 0);
  Bot.step(st, { ETH: { price: 100, fast: 101, slow: 99 } }, H, cfg);
  Bot.step(st, { ETH: { price: 100, fast: 98.8, slow: 99 } }, 2 * H, cfg);
  assert.ok(st.pos.ETH, 'innerhalb des Abstands halten');
  Bot.step(st, { ETH: { price: 100, fast: 98, slow: 99 } }, 3 * H, cfg);
  assert.ok(!st.pos.ETH);
});
