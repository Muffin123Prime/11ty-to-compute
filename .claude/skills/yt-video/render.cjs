#!/usr/bin/env node
/* render.cjs - rendert Szenen aus scene.html Bild für Bild zu MP4 (oder ein Standbild).

   node render.cjs jobs.json [--workers 3]

   jobs.json: [{ "scene": { ...Szenendaten... }, "out": "scene-01.mp4" }, { "scene": {...}, "still": "thumb.jpg" }]

   Jedes Bild wird zu einem festen Zeitpunkt berechnet (keine Echtzeit-Aufnahme), deshalb ruckelt nichts,
   egal wie langsam der Rechner ist. Braucht Playwright mit Chromium und ffmpeg.
*/
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

function loadPlaywright() {
  try { return require('playwright'); } catch (e) { /* weiter unten */ }
  try { return require('playwright-core'); } catch (e) { /* weiter unten */ }
  console.error('Playwright fehlt. Installieren mit: npm install -g playwright && npx playwright install chromium');
  process.exit(2);
}

async function renderJob(browser, job) {
  const S = job.scene;
  const page = await browser.newPage({ viewport: { width: S.W, height: S.H }, deviceScaleFactor: 1 });
  page.on('pageerror', e => { console.error('Seitenfehler:', e.message); process.exitCode = 1; });
  await page.addInitScript(s => { window.SCENE = s; }, S);
  await page.goto('file://' + path.join(__dirname, 'scene.html'));
  await page.evaluate(() => window.__setup());

  if (job.still) {
    await page.evaluate(t => window.__seek(t), job.t != null ? job.t : S.dur);
    const type = /\.png$/i.test(job.still) ? 'png' : 'jpeg';
    await page.screenshot({ path: job.still, type, ...(type === 'jpeg' ? { quality: 92 } : {}) });
    await page.close();
    return;
  }

  const fps = S.fps || 30;
  const frames = Math.max(1, Math.round(S.dur * fps));
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
    '-vf', 'scale=in_range=pc:out_range=tv:out_color_matrix=bt709:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-r', String(fps),
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-video_track_timescale', '15360',
    job.out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((res, rej) => ff.on('close', c => (c === 0 ? res() : rej(new Error('ffmpeg beendet mit ' + c)))));
  ff.stdin.on('error', () => {});
  for (let i = 0; i < frames; i++) {
    await page.evaluate(t => window.__seek(t), i / fps);
    const buf = await page.screenshot({ type: 'jpeg', quality: 93 });
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  }
  ff.stdin.end();
  await done;
  await page.close();
}

(async () => {
  const args = process.argv.slice(2);
  if (!args[0]) { console.error('Aufruf: node render.cjs jobs.json [--workers N]'); process.exit(2); }
  const jobs = JSON.parse(fs.readFileSync(args[0], 'utf8'));
  const wi = args.indexOf('--workers');
  const workers = Math.max(1, Math.min(wi >= 0 ? +args[wi + 1] : 3, jobs.length));
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({ args: ['--font-render-hinting=none'] });
  let next = 0, finished = 0;
  const started = Date.now();
  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next++];
      await renderJob(browser, job);
      finished++;
      console.log(`  gerendert ${finished}/${jobs.length}: ${path.basename(job.out || job.still)} (${((Date.now() - started) / 1000).toFixed(0)} s)`);
    }
  }
  try { await Promise.all(Array.from({ length: workers }, worker)); }
  catch (e) { console.error(e.message); process.exitCode = 1; }
  await browser.close();
  process.exit(process.exitCode || 0); // sonst hält ein offenes ffmpeg den Ablauf nach einem Fehler fest
})();
