/*
 * Krypto-Bot – Handelslogik.
 * Läuft im Browser (window.Bot) und in Node (require), damit sie testbar ist.
 *
 * Der Bot entscheidet einmal pro abgeschlossener Stundenkerze. Weil die
 * Entscheidung nur von den Kerzen abhängt, lässt sich verpasste Zeit
 * nachspielen: Wird die App nach zwei Tagen wieder geöffnet, werden die
 * 48 Kerzen dazwischen der Reihe nach abgearbeitet.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Bot = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var HOUR = 3600000;

  var DEFAULTS = {
    fast: 12,        // schneller Durchschnitt (Stunden)
    slow: 48,        // langsamer Durchschnitt (Stunden)
    rsiLen: 14,
    rsiMin: 45,      // darunter: kein Schwung, kein Kauf
    rsiMax: 72,      // darüber: schon heiß gelaufen, kein Kauf
    stop: 0.05,      // Verkauf bei 5 % unter Einstieg
    trail: 0.08,     // Verkauf bei 8 % unter dem Höchststand seit Kauf
    fee: 0.001,      // 0,1 % Gebühr pro Kauf und pro Verkauf
    maxPos: 3,       // höchstens so viele Coins gleichzeitig
    minOrder: 5,     // Börsen nehmen meist nichts unter 5 €
    cooldown: 6      // Stunden Pause für einen Coin nach einem Verkauf
  };

  function ema(values, n) {
    var k = 2 / (n + 1), out = new Array(values.length), e = values[0];
    for (var i = 0; i < values.length; i++) {
      e = i === 0 ? values[0] : values[i] * k + e * (1 - k);
      out[i] = e;
    }
    return out;
  }

  // RSI nach Wilder. Vor genügend Daten steht 50 (neutral).
  function rsi(values, n) {
    var out = new Array(values.length), gain = 0, loss = 0;
    for (var i = 0; i < values.length; i++) {
      if (i === 0) { out[i] = 50; continue; }
      var d = values[i] - values[i - 1];
      var g = d > 0 ? d : 0, l = d < 0 ? -d : 0;
      if (i <= n) {
        gain += g / n; loss += l / n;
        out[i] = i < n ? 50 : toRsi(gain, loss);
      } else {
        gain = (gain * (n - 1) + g) / n;
        loss = (loss * (n - 1) + l) / n;
        out[i] = toRsi(gain, loss);
      }
    }
    return out;
  }
  function toRsi(gain, loss) {
    if (loss === 0) return gain === 0 ? 50 : 100;
    return 100 - 100 / (1 + gain / loss);
  }

  function newState(budget, now) {
    return {
      v: 1,
      budget: budget,
      cash: budget,
      pos: {},        // sym -> { qty, entry, peak, last, t }
      trades: [],     // neueste zuletzt
      equity: [{ t: now, v: budget }],
      lastT: 0,       // Öffnungszeit der letzten verarbeiteten Kerze
      cool: {},       // sym -> Zeitpunkt, ab dem wieder gekauft werden darf
      fees: 0,
      startedAt: now
    };
  }

  function equityOf(state, prices) {
    var v = state.cash;
    for (var sym in state.pos) {
      var p = state.pos[sym];
      var price = prices && prices[sym] != null ? prices[sym] : p.last;
      v += p.qty * price;
    }
    return v;
  }

  function sell(state, sym, price, t, reason, cfg) {
    var p = state.pos[sym];
    var gross = p.qty * price, fee = gross * cfg.fee;
    state.cash += gross - fee;
    state.fees += fee;
    state.trades.push({
      t: t, sym: sym, side: 'sell', price: price, qty: p.qty,
      eur: gross - fee, fee: fee, reason: reason,
      pnl: gross - fee - p.cost
    });
    delete state.pos[sym];
    state.cool[sym] = t + cfg.cooldown * HOUR;
  }

  function buy(state, sym, price, eur, t, cfg) {
    var fee = eur * cfg.fee, qty = (eur - fee) / price;
    state.cash -= eur;
    state.fees += fee;
    state.pos[sym] = { qty: qty, entry: price, peak: price, last: price, cost: eur, t: t };
    state.trades.push({
      t: t, sym: sym, side: 'buy', price: price, qty: qty,
      eur: eur, fee: fee, reason: 'trend'
    });
  }

  /*
   * Eine Entscheidungsrunde. snap: sym -> { price, fast, slow, rsi }.
   * t ist der Zeitpunkt der Entscheidung (Kerzenschluss).
   */
  function step(state, snap, t, cfg) {
    var sym, s, p;

    // 1. Verkaufen, was die Regeln verletzt.
    for (sym in state.pos) {
      s = snap[sym];
      if (!s) continue;
      p = state.pos[sym];
      p.last = s.price;
      if (s.price > p.peak) p.peak = s.price;
      if (s.price <= p.entry * (1 - cfg.stop)) sell(state, sym, s.price, t, 'stop', cfg);
      else if (s.price <= p.peak * (1 - cfg.trail)) sell(state, sym, s.price, t, 'trail', cfg);
      else if (s.fast < s.slow) sell(state, sym, s.price, t, 'trend', cfg);
    }

    // 2. Kaufen, was im Aufwärtstrend ist – die stärksten zuerst.
    var held = Object.keys(state.pos).length;
    var slots = cfg.maxPos - held;
    if (slots > 0) {
      var cands = [];
      for (sym in snap) {
        s = snap[sym];
        if (state.pos[sym]) continue;
        if (state.cool[sym] && t < state.cool[sym]) continue;
        if (s.fast > s.slow && s.price > s.slow && s.rsi >= cfg.rsiMin && s.rsi <= cfg.rsiMax) {
          cands.push({ sym: sym, score: s.fast / s.slow - 1, price: s.price });
        }
      }
      cands.sort(function (a, b) { return b.score - a.score; });
      var prices = {};
      for (sym in snap) prices[sym] = snap[sym].price;
      var perSlot = equityOf(state, prices) / cfg.maxPos;
      for (var i = 0; i < cands.length && slots > 0; i++) {
        // Der letzte freie Platz bekommt das ganze Restgeld.
        var eur = slots === 1 ? state.cash : Math.min(perSlot, state.cash);
        if (eur < cfg.minOrder) break;
        buy(state, cands[i].sym, cands[i].price, eur, t, cfg);
        slots--;
      }
    }

    var px = {};
    for (sym in snap) px[sym] = snap[sym].price;
    state.equity.push({ t: t, v: equityOf(state, px) });
  }

  /*
   * Arbeitet alle abgeschlossenen Kerzen nach state.lastT ab.
   * series: sym -> [{ t, c }] (aufsteigend, nur abgeschlossene Kerzen).
   * Gibt die Zahl der verarbeiteten Kerzen zurück.
   */
  function run(state, series, cfg) {
    cfg = cfg || DEFAULTS;
    var ind = {}, times = {}, sym, i;
    for (sym in series) {
      var closes = series[sym].map(function (k) { return k.c; });
      ind[sym] = {
        fast: ema(closes, cfg.fast), slow: ema(closes, cfg.slow),
        rsi: rsi(closes, cfg.rsiLen), idx: {}
      };
      for (i = 0; i < series[sym].length; i++) {
        ind[sym].idx[series[sym][i].t] = i;
        times[series[sym][i].t] = true;
      }
    }
    var all = Object.keys(times).map(Number).sort(function (a, b) { return a - b; });
    var warm = cfg.slow * 2, done = 0;
    for (var n = 0; n < all.length; n++) {
      var t = all[n];
      if (t <= state.lastT) continue;
      var snap = {};
      for (sym in series) {
        i = ind[sym].idx[t];
        if (i === undefined || i < warm) continue;
        snap[sym] = {
          price: series[sym][i].c, fast: ind[sym].fast[i],
          slow: ind[sym].slow[i], rsi: ind[sym].rsi[i]
        };
      }
      state.lastT = t;
      if (!Object.keys(snap).length) continue;
      step(state, snap, t + HOUR, cfg);
      done++;
    }
    trim(state);
    return done;
  }

  function trim(state) {
    if (state.equity.length > 3000) state.equity = state.equity.slice(-3000);
    if (state.trades.length > 1000) state.trades = state.trades.slice(-1000);
  }

  // Aktueller Stand jedes Coins für die Marktübersicht.
  function market(series, cfg) {
    cfg = cfg || DEFAULTS;
    var out = {};
    for (var sym in series) {
      var k = series[sym];
      if (!k.length) continue;
      var closes = k.map(function (x) { return x.c; });
      var f = ema(closes, cfg.fast), s = ema(closes, cfg.slow), r = rsi(closes, cfg.rsiLen);
      var n = closes.length - 1, d = Math.max(0, n - 24);
      out[sym] = {
        price: closes[n], fast: f[n], slow: s[n], rsi: r[n],
        up: f[n] > s[n], change24: closes[n] / closes[d] - 1
      };
    }
    return out;
  }

  /*
   * Rückblick: dieselben Regeln auf den vergangenen Kerzen, zum Vergleich
   * daneben "einfach alle Coins zu gleichen Teilen kaufen und liegen lassen".
   */
  function backtest(series, budget, cfg) {
    cfg = cfg || DEFAULTS;
    var st = newState(budget, 0);
    st.equity = [];
    run(st, series, cfg);
    if (!st.equity.length) return null;
    var from = st.equity[0].t, to = st.equity[st.equity.length - 1].t;
    var syms = Object.keys(series), hold = 0, counted = 0;
    syms.forEach(function (sym) {
      var k = series[sym], first = null, last = null;
      for (var i = 0; i < k.length; i++) {
        var close = k[i].t + HOUR;
        if (close >= from && first === null) first = k[i].c;
        if (close <= to) last = k[i].c;
      }
      if (first && last) { hold += last / first; counted++; }
    });
    var sells = st.trades.filter(function (x) { return x.side === 'sell'; });
    return {
      from: from, to: to,
      end: st.equity[st.equity.length - 1].v,
      hold: counted ? budget * (hold / counted) * (1 - cfg.fee) : budget,
      trades: st.trades.length,
      wins: sells.filter(function (x) { return x.pnl > 0; }).length,
      losses: sells.filter(function (x) { return x.pnl <= 0; }).length,
      fees: st.fees
    };
  }

  return {
    HOUR: HOUR, DEFAULTS: DEFAULTS,
    ema: ema, rsi: rsi, newState: newState, equityOf: equityOf,
    step: step, run: run, market: market, backtest: backtest
  };
});
