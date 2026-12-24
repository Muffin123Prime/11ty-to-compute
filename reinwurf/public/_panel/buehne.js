// Die Bühne: kleine Websites in Schwarz-Weiß kreisen um die Mitte. Zieht man eine Datei
// heran, werden sie angesaugt, beim Hochladen verschwinden sie im Strudel.
const FARBEN = ["#ffffff", "#000000", "#cfcfcf", "#ffffff", "#5c5c5c", "#8f8f8f"];
const tinte = (farbe) => (farbe === "#000000" || farbe === "#5c5c5c" ? "#ffffff" : "#000000");
const ruhig = matchMedia("(prefers-reduced-motion: reduce)");

function blatt(c, b, h, farbe, art) {
  c.fillStyle = farbe;
  c.beginPath();
  c.roundRect(-b / 2, -h / 2, b, h, b * 0.09);
  c.fill();
  c.lineWidth = Math.max(1, b / 50);
  c.strokeStyle = c.fillStyle = tinte(farbe);
  c.stroke();
  const u = b / 16;
  for (let i = 0; i < 3; i++) {
    c.beginPath();
    c.arc(-b / 2 + u * (1.7 + i * 1.5), -h / 2 + u * 1.7, u * 0.45, 0, 7);
    c.fill();
  }
  const zeile = (x, y, br, ho) => c.fillRect(-b / 2 + u * x, -h / 2 + u * y, u * br, u * ho);
  if (art === 0) { zeile(1.5, 4, 9, 1.8); zeile(1.5, 7, 12, 0.7); zeile(1.5, 8.6, 10, 0.7); }
  else if (art === 1) { zeile(1.5, 4, 5.8, 5); zeile(8.5, 4, 6, 1.4); zeile(8.5, 6.4, 5, 0.7); zeile(8.5, 8, 6, 0.7); }
  else { zeile(3.5, 4, 9, 1.4); zeile(5, 7, 6, 2.2); }
}

export function buehne() {
  const flaeche = document.createElement("canvas");
  flaeche.className = "buehne";
  flaeche.setAttribute("aria-hidden", "true");
  const c = flaeche.getContext("2d");
  const zettel = Array.from({ length: 30 }, (_, i) => ({
    w: (i / 30) * Math.PI * 2 + Math.random() * 0.25,
    r: 0.82 + ((i * 7) % 10) / 24,
    g: 0.75 + ((i * 3) % 7) / 9,
    dreh: Math.random() * 7, tempo: 0.4 + Math.random() * 0.6, kipp: (Math.random() - 0.5) * 0.7,
    farbe: FARBEN[i % FARBEN.length], art: i % 3,
  }));
  let sog = 0, sogZiel = 0, schluck = 0, schluckZiel = 0, mx = 0, my = 0, zx = 0, zy = 0;
  let sichtbar = true, zuletzt = 0, laeuft = false;

  function malen(dt) {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const B = flaeche.clientWidth, H = flaeche.clientHeight;
    if (!B || !H) return;
    if (flaeche.width !== Math.round(B * dpr) || flaeche.height !== Math.round(H * dpr)) {
      flaeche.width = Math.round(B * dpr);
      flaeche.height = Math.round(H * dpr);
    }
    const weich = 1 - Math.exp(-dt * 4);
    sog += (sogZiel - sog) * weich;
    schluck += (schluckZiel - schluck) * weich;
    mx += (zx - mx) * weich;
    my += (zy - my) * weich;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, B, H);
    const hoch = H > B; // Handy: Kreis steht hochkant
    const rx = B * (hoch ? 0.47 : 0.45), ry = H * (hoch ? 0.45 : 0.42);
    const basis = Math.min(92, Math.max(46, B / 14));
    const eng = (1 - sog * 0.3) * (1 - schluck * 0.97);
    for (const z of zettel) {
      z.w += dt * (0.07 + sog * 0.5 + schluck * 3) * z.tempo;
      z.dreh += dt * z.tempo * (0.5 + sog + schluck * 3);
    }
    for (const z of [...zettel].sort((a, b) => Math.sin(a.w) - Math.sin(b.w))) {
      const tiefe = Math.sin(z.w); // -1 hinten, 1 vorne
      const s = (0.72 + tiefe * 0.28) * z.g * (1 - schluck * 0.8);
      c.save();
      c.globalAlpha = 0.45 + (tiefe + 1) * 0.275;
      c.translate(B / 2 + Math.cos(z.w) * rx * z.r * eng + mx * 26 * s, H / 2 + Math.sin(z.w) * ry * z.r * eng + my * 18 * s);
      c.rotate(z.kipp + Math.sin(z.dreh * 0.6) * 0.15);
      c.scale(s * (0.35 + 0.65 * Math.abs(Math.cos(z.dreh * 0.7))), s); // tut so, als würde sich das Blatt drehen
      blatt(c, basis, basis * 0.72, z.farbe, z.art);
      c.restore();
    }
  }
  function takt(t) {
    if (!flaeche.isConnected || !sichtbar || ruhig.matches) return (laeuft = false);
    malen(Math.min(0.05, (t - zuletzt) / 1000));
    zuletzt = t;
    requestAnimationFrame(takt);
  }
  function start() {
    if (ruhig.matches) return malen(0);
    if (laeuft) return;
    laeuft = true;
    zuletzt = performance.now();
    requestAnimationFrame(takt);
  }
  new IntersectionObserver(([e]) => (sichtbar = e.isIntersecting) && start()).observe(flaeche);
  new ResizeObserver(() => ruhig.matches && malen(0)).observe(flaeche);
  const maus = (e) => {
    if (!flaeche.isConnected) return removeEventListener("pointermove", maus);
    zx = e.clientX / innerWidth - 0.5;
    zy = e.clientY / innerHeight - 0.5;
  };
  // Erst anmelden, wenn die Bühne wirklich steht, sonst meldet sie sich gleich wieder ab.
  requestAnimationFrame(() => addEventListener("pointermove", maus, { passive: true }));
  flaeche.sog = (an) => (sogZiel = an ? 1 : 0);
  flaeche.schluck = (an) => (schluckZiel = an ? 1 : 0);
  return flaeche;
}

export function konfetti(ort) {
  if (ruhig.matches) return;
  const f = document.createElement("canvas");
  f.className = "konfetti";
  f.width = innerWidth;
  f.height = innerHeight;
  ort.append(f);
  const c = f.getContext("2d");
  const teile = Array.from({ length: 90 }, (_, i) => {
    const w = Math.random() * Math.PI * 2, v = 380 + Math.random() * 900;
    return { x: f.width / 2, y: f.height * 0.45, vx: Math.cos(w) * v, vy: Math.sin(w) * v - 420, d: Math.random() * 7, vd: (Math.random() - 0.5) * 12, g: 16 + Math.random() * 26, farbe: FARBEN[i % 6], art: i % 3 };
  });
  const beginn = performance.now();
  let vorher = beginn;
  requestAnimationFrame(function takt(t) {
    const dt = Math.min(0.05, Math.max(0, t - vorher) / 1000), alter = (t - beginn) / 1000;
    vorher = t;
    if (alter > 2.6 || !f.isConnected) return f.remove();
    c.clearRect(0, 0, f.width, f.height);
    c.globalAlpha = Math.min(1, Math.max(0, 2.6 - alter));
    for (const p of teile) {
      p.vx *= 1 - dt * 1.6;
      p.vy = p.vy * (1 - dt * 1.2) + 900 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.d += p.vd * dt;
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.d * 0.4);
      c.scale(Math.cos(p.d), 1);
      blatt(c, p.g, p.g * 0.72, p.farbe, p.art);
      c.restore();
    }
    requestAnimationFrame(takt);
  });
}
