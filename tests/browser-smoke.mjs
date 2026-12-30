// Smoke test dei browser (headless Chrome via puppeteer-core) sulla build in dist/:
//  A) ?solo=1 su hosting statico: net "locale", mondo vivo, pausa, save/load localStorage
//  B) fallback automatico senza ?solo e senza server: dopo i fallimenti WS parte solo
//  C) file:// sul single-file dist/bioma.html (se presente): apre da doppio clic, mondo vivo
//  D) modalità client+server (server/index.js con BIOMA_DATA isolato): net "collegato"
// Uso: npm run build && node tests/browser-smoke.mjs   (CHROME_PATH per forzare il browser)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(root, 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

// trova un browser Chromium: CHROME_PATH oppure i percorsi usuali per piattaforma
function findChrome() {
  const cands = [];
  if (process.env.CHROME_PATH) cands.push(process.env.CHROME_PATH);
  if (process.platform === 'win32') {
    const pf = process.env['ProgramFiles'] || 'C:/Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)';
    const local = process.env.LOCALAPPDATA || '';
    cands.push(
      pf + '/Google/Chrome/Application/chrome.exe',
      pf86 + '/Google/Chrome/Application/chrome.exe',
      local + '/Google/Chrome/Application/chrome.exe',
      pf + '/Microsoft/Edge/Application/msedge.exe',
      pf86 + '/Microsoft/Edge/Application/msedge.exe',
    );
  } else if (process.platform === 'darwin') {
    cands.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    );
  } else {
    cands.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium', '/usr/bin/chromium-browser');
  }
  return cands.find(p => p && fs.existsSync(p)) || null;
}

const CHROME = findChrome();
if (!CHROME) {
  console.log('SKIP browser-smoke: nessun Chrome trovato (imposta CHROME_PATH)');
  process.exit(0);
}
if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('Manca dist/index.html: esegui prima `npm run build`');
  process.exit(1);
}

// server statico SENZA WebSocket: simula un hosting tipo GitHub Pages
function startStaticServer() {
  const srv = http.createServer((req, res) => {
    const url = (req.url || '/').split('?')[0];
    const file = path.join(DIST, url === '/' ? 'index.html' : url);
    const rel = path.relative(DIST, file);
    if (rel.startsWith('..') || path.isAbsolute(rel)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(buf);
    });
  });
  return new Promise(resolve => srv.listen(0, '127.0.0.1', () => resolve(srv)));
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

async function startSimServer() {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bioma-test-'));
  const child = spawn(process.execPath, [path.join(root, 'server', 'index.js')], {
    cwd: root,
    env: { ...process.env, PORT: String(port), BIOMA_DATA: dataDir },
    stdio: 'ignore',
  });
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const up = await new Promise(resolve => {
      const req = http.get(`http://127.0.0.1:${port}/`, res => { res.resume(); resolve(res.statusCode === 200); });
      req.on('error', () => resolve(false));
    });
    if (up) break;
    await new Promise(r => setTimeout(r, 150));
  }
  return { port, child, dataDir };
}

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { console.log('  ok - ' + name); pass++; }
  else { console.error('  FAIL - ' + name + (extra ? ' - ' + extra : '')); fail++; }
};
const errors = [];
const wait = ms => new Promise(r => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

async function newPage() {
  const page = await browser.newPage();
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const txt = m.text();
    const url = m.location()?.url || '';
    if (url.includes('favicon')) return;
    // atteso: su hosting statico / file:// il WS non c'è e Chrome logga il fallimento
    if (txt.includes('WebSocket connection to')) return;
    errors.push('console: ' + txt);
  });
  return page;
}

let srv, sim;
try {
  srv = await startStaticServer();
  const PORT = srv.address().port;

  // ---- A) ?solo=1: mondo vivo nel browser + save/load localStorage ----
  {
    const page = await newPage();
    await page.goto(`http://127.0.0.1:${PORT}/?solo=1&seed=7`, { waitUntil: 'networkidle0' });
    await page.waitForFunction('window.__bioma && window.__bioma.ST');
    await wait(2500);
    const net = await page.$eval('#stat-net', el => el.textContent);
    ok('A: net "locale" con ?solo=1', net === 'locale', net);
    const pop0 = await page.evaluate(() => ({ prey: window.__bioma.preyCells.length, t: window.__bioma.ST.simT }));
    ok('A: mondo vivo (prede presenti)', pop0.prey > 0, `prede=${pop0.prey}`);
    await wait(1500);
    const t1 = await page.evaluate(() => window.__bioma.ST.simT);
    ok('A: la simulazione avanza', t1 > pop0.t, `simT ${pop0.t.toFixed(1)} -> ${t1.toFixed(1)}`);
    // pausa via tap
    await page.click('#btn-pause');
    await wait(400);
    const paused = await page.evaluate(() =>
      window.__bioma.ST.paused && !document.getElementById('btn-pause').textContent.includes('Pausa'));
    ok('A: pausa funziona in solo', paused);
    await page.click('#btn-pause');
    await wait(300);
    // switch lingua IT -> EN -> IT (persistito, poi ripristina default IT)
    const langSel = await page.$('#lang-select');
    ok('A: switch lingua presente', !!langSel);
    if (langSel) {
      await page.select('#lang-select', 'en');
      await wait(350);
      const en = await page.evaluate(() => ({
        lang: document.documentElement.lang,
        ls: localStorage.getItem('bioma3d.lang.v1'),
        prey: document.getElementById('hud').textContent.includes('Prey'),
        help: document.querySelector('#ov-bioma h2').textContent,
      }));
      ok('A: lingua EN attiva (HUD e guida)', en.lang === 'en' && en.ls === 'en' && en.prey && /How the biome works/.test(en.help), JSON.stringify(en));
      await page.select('#lang-select', 'it');
      await wait(300);
      const it = await page.evaluate(() => ({
        lang: document.documentElement.lang,
        ls: localStorage.getItem('bioma3d.lang.v1'),
        prey: document.getElementById('hud').textContent.includes('Prede'),
      }));
      ok('A: ritorno lingua IT', it.lang === 'it' && it.ls === 'it' && it.prey, JSON.stringify(it));
    }
    // save -> localStorage, load -> mondo ripristinato
    await page.click('#btn-save');
    await wait(500);
    const saved = await page.evaluate(() => ({
      saved: window.__bioma.ST.saved,
      ls: !!localStorage.getItem('bioma3d.save.v1'),
      loadEnabled: !document.getElementById('btn-load').disabled,
    }));
    ok('A: save in localStorage', saved.saved && saved.ls && saved.loadEnabled, JSON.stringify(saved));
    await page.click('#btn-load');
    await wait(800);
    const reloaded = await page.evaluate(() => window.__bioma.preyCells.length);
    ok('A: load dal browser (mondo ripristinato)', reloaded > 0, `prede=${reloaded}`);
    // pannello Sfida: si apre, mostra gli scenari e avvia una run
    await page.click('#mode-calibra');
    await wait(300);
    const sfidaOpen = await page.evaluate(() =>
      document.getElementById('sfida').classList.contains('show') &&
      document.querySelectorAll('#sfida-body .sf-card').length > 0 &&
      document.body.classList.contains('calibra'));
    ok('A: pannello Sfida si apre con gli scenari', sfidaOpen);
    await page.click('#sfida-body #sf-start');
    await wait(800);
    const running = await page.evaluate(() => {
      const st = window.__sfida && window.__sfida.state();
      const hud = document.getElementById('sfidahud');
      return !!st && st.phase === 'running' && !!hud && hud.classList.contains('show');
    });
    ok('A: run Sfida avviata (HUD live visibile)', running);
    await page.close();
  }

  // ---- B) fallback automatico senza ?solo ----
  {
    const page = await newPage();
    await page.goto(`http://127.0.0.1:${PORT}/?seed=11`, { waitUntil: 'networkidle0' });
    await wait(5000);   // 2 fallimenti WS con backoff 2s -> solo
    const net = await page.$eval('#stat-net', el => el.textContent);
    ok('B: fallback automatico a solo senza server', net === 'locale', net);
    const pop = await page.evaluate(() => window.__bioma.preyCells.length);
    ok('B: mondo vivo dopo il fallback', pop > 0, `prede=${pop}`);
    await page.close();
  }

  // ---- C) single-file da file:// (doppio clic, se la build single è presente) ----
  const singleFile = path.join(DIST, 'bioma.html');
  if (fs.existsSync(singleFile)) {
    const page = await newPage();
    await page.goto('file:///' + singleFile.replace(/\\/g, '/'), { waitUntil: 'networkidle0' });
    await wait(5000);
    const net = await page.$eval('#stat-net', el => el.textContent);
    ok('C: file:// parte in solo', net === 'locale', net);
    const pop = await page.evaluate(() => window.__bioma.preyCells.length);
    ok('C: mondo vivo da file://', pop > 0, `prede=${pop}`);
    await page.close();
  } else {
    console.log('  skip - C: dist/bioma.html assente (esegui `npm run build:single`)');
  }

  // ---- D) client + server vero (WS) con dati isolati ----
  {
    sim = await startSimServer();
    const page = await newPage();
    await page.goto(`http://127.0.0.1:${sim.port}/?seed=5`, { waitUntil: 'networkidle0' });
    await page.waitForFunction('window.__bioma && window.__bioma.ST', { timeout: 15000 });
    // attende che il WS si colleghi e arrivi il primo snapshot
    await page.waitForFunction(() => document.getElementById('stat-net').textContent === 'collegato',
      { timeout: 15000 });
    await wait(1500);
    const net = await page.$eval('#stat-net', el => el.textContent);
    ok('D: net "collegato" con server', net === 'collegato', net);
    const info = await page.evaluate(() => ({ prey: window.__bioma.preyCells.length, t: window.__bioma.ST.simT }));
    ok('D: mondo vivo dal server', info.prey > 0, `prede=${info.prey}`);
    await wait(1500);
    const t1 = await page.evaluate(() => window.__bioma.ST.simT);
    ok('D: la simulazione sul server avanza', t1 > info.t, `simT ${info.t.toFixed(1)} -> ${t1.toFixed(1)}`);
    await page.close();
  }

  ok('zero errori JS su tutte le pagine', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  if (srv) srv.close();
  if (sim) {
    sim.child.kill();
    await wait(300);
    try { fs.rmSync(sim.dataDir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

console.log(`\n${pass} ok, ${fail} fail`);
process.exit(fail ? 1 : 0);
