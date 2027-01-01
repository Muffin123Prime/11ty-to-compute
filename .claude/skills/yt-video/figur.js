/* figur.js - das Maskottchen (nach der Vorlage des Kanalinhabers) und die Weltkugel.
   Beides wird zu jedem Zeitpunkt t berechnet, nicht in Echtzeit abgespielt. */
(() => {
  const clamp = x => Math.min(1, Math.max(0, x));
  const io = x => { x = clamp(x); return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
  const back = x => { x = clamp(x); const c = 1.5; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
  const mix = (a, b, p) => a + (b - a) * p;

  // Hülle um zwei Kreise: so entstehen die konischen Arme und Beine der Vorlage
  function limb(x1, y1, r1, x2, y2, r2) {
    const a = Math.atan2(y2 - y1, x2 - x1), d = Math.hypot(x2 - x1, y2 - y1), b = Math.acos((r1 - r2) / d);
    const P = (x, y, r, w) => (x + r * Math.cos(w)).toFixed(2) + ' ' + (y + r * Math.sin(w)).toFixed(2);
    return `M${P(x1, y1, r1, a + b)}A${r1} ${r1} 0 1 1 ${P(x1, y1, r1, a - b)}L${P(x2, y2, r2, a - b)}A${r2} ${r2} 0 0 1 ${P(x2, y2, r2, a + b)}Z`;
  }
  const SVG = `<svg viewBox="127 0 193 440" style="overflow:visible;width:100%;height:100%;display:block">
    <defs><linearGradient id="fg" gradientUnits="userSpaceOnUse" x1="120" y1="70" x2="310" y2="400">
      <stop offset="0" stop-color="#74beff"/><stop offset=".5" stop-color="#489dff"/><stop offset="1" stop-color="#1f7dff"/></linearGradient></defs>
    <ellipse id="f-sh" cx="223" cy="438" rx="84" ry="9" fill="#0b1b2b" opacity=".1"/>
    <g id="f-all" fill="url(#fg)">
      <path d="${limb(204, 250, 23, 179, 411, 24.5)}"/><path d="${limb(243, 250, 23, 268, 411, 24.5)}"/>
      <g id="f-up">
        <g id="f-l"><path d="${limb(181.5, 139, 24.5, 147, 233, 20)}"/></g>
        <g id="f-r"><path d="${limb(266.5, 139, 24.5, 300, 233, 20)}"/></g>
        <path d="M205 101H243C268 101 285 116 290.500 137C293 158 268 164 264 190L267 250Q262 282 228 288Q223.500 285 219 288Q185 282 180 250L183 190C179 164 155 158 157.500 137C163 116 180 101 205 101Z"/>
        <circle id="f-h" cx="224" cy="51" r="40"/>
      </g></g></svg>`;

  window.figurSVG = SVG;
  window.Figur = {
    add(S) { const d = document.createElement('div'); d.id = 'figur'; d.innerHTML = SVG; document.body.appendChild(d); this.S = S; this.seek(0); },
    seek(t) {
      const el = document.getElementById('figur'); if (!el) return;
      const S = this.S, g = (S.offset || 0) + t, q = id => el.querySelector('#' + id);
      const thumb = S.type === 'thumb', hero = S.type === 'title' || S.type === 'outro';
      // Groß bei Titel und Schluss, sonst klein in der Ecke. Am Szenenrand immer in der Ecke: so springt nichts.
      const big = thumb ? 1 : !hero ? 0 : (S.first ? 1 : io(t / .7)) * (S.last ? 1 : 1 - io((t - S.dur + .55) / .55));
      const on = thumb ? 1 : io((t - .25) / .45) * (S.last ? 1 : 1 - io((t - S.dur + .5) / .45));
      const small = S.short ? { x: 3.5, b: 19, h: 22 } : { x: 3.5, b: 2.6, h: 23 };
      const large = S.short ? { x: 2.5, b: 17, h: 29 } : thumb ? { x: S.image ? 2 : 4, b: 2.5, h: S.image ? 30 : S.ort ? 36 : 50 } : { x: 11, b: 4.5, h: 42 };
      const h = mix(small.h, large.h, big), enter = S.first && !thumb ? back((t - .1) / .7) : 1;
      el.style.height = h + 'rem'; el.style.width = h * 193 / 440 + 'rem'; el.style.bottom = mix(small.b, large.b, big) + 'rem';
      el.style[S.short ? 'left' : 'right'] = mix(small.x, large.x, big) + 'rem';
      el.style.transform = `translateY(${(1 - enter) * 120}%)`;

      const talk = (S.captions || []).some(c => t >= c.t0 && t < c.t1) ? 1 : 0;
      const breathe = Math.sin(g * 2.1) * 1.6;
      let l = Math.sin(g * 1.7) * 2, r = -Math.sin(g * 1.7 + .6) * 2;
      if (thumb) r = -128;
      else if (hero) r = mix(r, -124 + Math.sin(t * 7.5) * 15, on);
      else if (S.short) r = mix(r, -132 + Math.sin(g * 2.4) * 4, on);
      else {
        // Zeigt auf den Inhalt und tippt bei jedem neuen Punkt kurz nach
        const tap = (S.at || []).reduce((m, a) => m + Math.exp(-Math.pow((t - a - .12) / .13, 2)), 0);
        l = mix(l, 76 + Math.sin(g * 2.4) * 3 + 11 * Math.min(1, tap), on);
      }
      q('f-l').setAttribute('transform', `rotate(${l} 181.5 139)`);
      q('f-r').setAttribute('transform', `rotate(${r} 266.5 139)`);
      q('f-up').setAttribute('transform', `translate(0 ${breathe})`);
      q('f-h').setAttribute('transform', `translate(${hero ? 0 : mix(0, S.short ? 3 : -4, on)} ${talk * Math.sin(g * 11) * 1.8 - 1})`);
    },
  };

  let feats = null;
  window.Kugel = {
    // ort: { name, lat, lon, land }. from: Ort der vorigen Szene, von dort dreht sich die Kugel weiter.
    add(S, parent, mini) {
      const rem = parseFloat(document.documentElement.style.fontSize), R = (mini ? 3.7 : S.type === 'thumb' ? 19.5 : S.short ? 18 : 18.5) * rem;
      const size = Math.ceil(R * 2 + (mini ? 1 : 4) * rem), c = document.createElement('canvas');
      c.width = c.height = size; c.style.width = c.style.height = size + 'px'; c.className = mini ? 'kugel-mini' : 'kugel'; parent.appendChild(c);
      feats = feats || topojson.feature(WELT, WELT.objects.countries).features;
      const o = S.ort, to = [+o.lon, +o.lat], f = S.vonOrt ? [+S.vonOrt.lon, +S.vonOrt.lat] : [to[0] - 95, to[1] * .2 + 8];
      const same = Math.hypot(f[0] - to[0], f[1] - to[1]) < .01;
      Object.assign(this, { S, c, R, size, mini, to, same, rem, path: same ? () => to : d3.geoInterpolate(f, to),
        hit: this.land(o), weiter: !mini && S.vorKugel, from: f, hit0: S.vonOrt && this.land(S.vonOrt),
        all: { type: 'FeatureCollection', features: feats }, lines: topojson.mesh(WELT, WELT.objects.countries, (a, b) => a !== b), grat: d3.geoGraticule10() });
      this.zoom = this.nah(this.hit, to); this.zoom0 = this.weiter ? this.nah(this.hit0, f) : 1;
      this.seek(0);
    },
    land(o) {
      const n = String(o.land || '').toLowerCase();
      return n && feats.find(x => [x.properties.de, x.properties.en, x.properties.iso].some(v => v && v.toLowerCase() === n));
    },
    // Kleine Länder werden herangezoomt, damit man das eingefärbte Land erkennt. Inselstaaten nicht: da wäre nur Wasser.
    nah(hit, ort) {
      if (!hit || d3.geoArea(hit) < 3e-4) return 1;
      const pts = [], take = a => typeof a[0] === 'number' ? pts.push(a) : a.forEach(take); take(hit.geometry.coordinates);
      const ds = pts.map(q => d3.geoDistance(q, ort)).sort((a, b) => a - b);
      return Math.min(3.6, Math.max(1, .32 / ds[Math.floor(ds.length * .8)]));
    },
    seek(t) {
      if (!this.c) return;
      const { S, c, R, size, mini, to, rem, same } = this, x = c.getContext('2d'), m = size / 2, still = S.type === 'thumb';
      const spin = still || same ? 1 : io((t - .1) / (mini ? 1.1 : 1.7)), center = this.path(spin);
      const show = still || this.weiter ? 1 : mini && same && S.vonMini ? 1 : back(t / .6);
      const r = R * (mini ? 1 : mix(.94, 1, still || this.weiter ? 1 : io(t / 1.8)));
      // Folgt wieder eine Kugel, bleibt sie stehen und dreht dort weiter. Sonst gleitet sie mit dem Text hinaus.
      const raus = mini || still || S.last || S.nachKugel ? 0 : Math.pow(clamp((t - S.dur + .42) / .42), 2.4);
      c.style.transform = `translateX(${-raus * 105 * rem}px) scale(${Math.max(0, show)})`;
      // Der Ort sitzt leicht über der Mitte, das sieht räumlicher aus
      const z = 1 + (this.zoom0 - 1) * (1 - io(t / .9))
        + (this.zoom - 1) * (still || mini && same && S.vonMini ? 1 : io((t - (mini ? .9 : 1.5)) / 1.3));
      const pr = d3.geoOrthographic().scale(r * z).translate([m, m]).rotate([-center[0], -center[1] * mix(.8, 1, clamp(z - 1))]).clipAngle(90).precision(.4);
      const p = d3.geoPath(pr, x), draw = (o, fill, stroke, w) => { x.beginPath(); p(o); if (fill) { x.fillStyle = fill; x.fill(); } if (stroke) { x.strokeStyle = stroke; x.lineWidth = w; x.stroke(); } };
      const alt = this.weiter && !same ? 1 - clamp(t / .4) : 0;
      // Steht die Kugel still, wird sie nur einmal gezeichnet; danach bewegt sich nur die Stecknadel.
      const fest = t >= 3 || still;
      x.clearRect(0, 0, size, size);
      if (fest && this.bild) { x.drawImage(this.bild, 0, 0); } else {
      const ring = () => { x.beginPath(); x.arc(m, m, r, 0, 7); };
      x.save(); ring(); x.clip(); x.fillStyle = '#dcf0fb'; x.fillRect(0, 0, size, size);
      if (!mini) draw(this.grat, null, 'rgba(255,255,255,.75)', rem * .07);
      draw(this.all, '#ffffff');
      if (this.hit0 && alt) { x.globalAlpha = alt; draw(this.hit0, '#89cff0'); x.globalAlpha = 1; }
      const hot = still ? 1 : clamp((t - (mini ? .7 : 1.2)) / .5) || (same && S.vonMini ? 1 : 0);
      if (this.hit && hot) { x.globalAlpha = hot; draw(this.hit, '#89cff0'); x.globalAlpha = 1; }
      draw(this.lines, null, '#b9cbd6', rem * (mini ? .035 : .06));
      x.restore();
      const sh = x.createRadialGradient(m - r * .35, m - r * .4, r * .2, m, m, r);
      sh.addColorStop(0, 'rgba(255,255,255,.35)'); sh.addColorStop(.55, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(40,90,125,.2)');
      ring(); x.fillStyle = sh; x.fill(); x.strokeStyle = '#111'; x.lineWidth = rem * (mini ? .13 : .16); x.stroke();
      if (fest) { this.bild = document.createElement('canvas'); this.bild.width = this.bild.height = size; this.bild.getContext('2d').drawImage(c, 0, 0); }
      }
      if (alt) { const q = pr(this.from); this.nadel(x, q[0], q[1], .85 * rem, alt); }
      // Stecknadel fällt auf den Ort
      const pin = still ? 1 : same && S.vonMini ? 1 : clamp((t - (mini ? .9 : 1.55)) / .35), q = pr(to);
      if (pin > 0) {
        const k = (mini ? .42 : .85) * rem, y = q[1] - (1 - back(pin)) * 6 * k;
        const pu = ((S.offset || 0) + t) * .55 % 1;
        if (pin === 1) { x.beginPath(); x.ellipse(q[0], q[1], 3.6 * k * pu, 2.2 * k * pu, 0, 0, 7); x.strokeStyle = `rgba(17,17,17,${.5 * (1 - pu)})`; x.lineWidth = .16 * k; x.stroke(); }
        this.nadel(x, q[0], y, k, Math.min(1, pin * 2));
      }
    },
    nadel(x, px, y, k, alpha) {
      x.globalAlpha = alpha; x.fillStyle = '#111'; x.beginPath(); x.moveTo(px, y);
      x.bezierCurveTo(px - .5 * k, y - 1.5 * k, px - 1.5 * k, y - 2 * k, px - 1.5 * k, y - 3.2 * k);
      x.arc(px, y - 3.2 * k, 1.5 * k, Math.PI, 0); x.bezierCurveTo(px + 1.5 * k, y - 2 * k, px + .5 * k, y - 1.5 * k, px, y); x.fill();
      x.fillStyle = '#fff'; x.beginPath(); x.arc(px, y - 3.2 * k, .6 * k, 0, 7); x.fill(); x.globalAlpha = 1;
    },
  };

  // Hintergrund: ein blasser Kreis, der beim Folienwechsel weich an seinen nächsten Platz gleitet
  const PLACE = [[78, 40, 30], [12, 78, 24], [60, 2, 26], [92, 78, 32], [30, 8, 20]];
  window.Kreis = {
    seek(S, t) {
      const e = document.getElementById('kreis'); if (!e) return;
      const n = S.nr || 0, a = PLACE[Math.max(0, n - 1) % 5], b = PLACE[n % 5], p = n ? io(t / 1) : 1;
      const [x, y, r] = a.map((v, i) => mix(v, b[i], p));
      e.style.cssText = `left:${x}%;top:${y}%;width:${r * 2}rem;height:${r * 2}rem;margin:${-r}rem 0 0 ${-r}rem`;
    },
  };
})();
