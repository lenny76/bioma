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
    // issue #48: successione vegetale — il suolo si arricchisce sotto copertura
    const suc = await page.evaluate(() => {
      const B = window.__bioma;
      B.resetVegField();
      B.ST.rainMem = 0; B.ST.droughtMem = 0;
      let x = 0, z = 0, b = 0;
      for (let px = -1200; px <= 1200; px += 40) for (let pz = -1200; pz <= 1200; pz += 40) {
        const bb = B.vegBaseAt(px, pz);
        if (bb > b) { b = bb; x = px; z = pz; }
      }
      for (let k = 0; k < 80; k++) B.updateVegField(1);
      const out = { b, soil: B.vegSoilAt(x, z), v: B.vegVAt(x, z) };
      B.resetVegField();
      return out;
    });
    ok('A: successione vegetale (fertilità del suolo e v crescono sotto copertura)',
      suc.b > 0.3 && suc.soil > 1.05 && suc.v > suc.b, JSON.stringify(suc));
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
        helpBioma: document.querySelector('#ov-bioma').textContent,
        helpSfida: document.querySelector('#ov-sfida').textContent,
        predBtn: document.getElementById('btn-pred').textContent,
        scavBtn: document.getElementById('btn-scav').textContent,
      }));
      ok('A: lingua EN attiva (HUD e guida)', en.lang === 'en' && en.ls === 'en' && en.prey && /How the biome works/.test(en.help), JSON.stringify(en));
      ok('A: guida EN completa e fedele (evoluzione, cronaca, stagni, Sfida) e pulsanti +Predatore/+Necrofago',
        /Evolution/.test(en.helpBioma) && /Chronicle/.test(en.helpBioma) && /Ponds, wildlife and landmarks/.test(en.helpBioma) &&
        /Calibration knobs/.test(en.helpSfida) && /Hints/.test(en.helpSfida) &&
        /Predator/.test(en.predBtn) && /Scavenger/.test(en.scavBtn),
        JSON.stringify({ predBtn: en.predBtn, scavBtn: en.scavBtn }));
      await page.select('#lang-select', 'it');
      await wait(300);
      const it = await page.evaluate(() => ({
        lang: document.documentElement.lang,
        ls: localStorage.getItem('bioma3d.lang.v1'),
        prey: document.getElementById('hud').textContent.includes('Prede'),
        helpBioma: document.querySelector('#ov-bioma').textContent,
        predBtn: document.getElementById('btn-pred').textContent,
      }));
      ok('A: ritorno lingua IT', it.lang === 'it' && it.ls === 'it' && it.prey, JSON.stringify(it));
      ok('A: guida IT aggiornata (evoluzione, cronaca, stagni) e pulsanti IT ripristinati',
        /Evoluzione/.test(it.helpBioma) && /Cronaca/.test(it.helpBioma) && /Stagni, fauna e landmark/.test(it.helpBioma) &&
        /Predatore/.test(it.predBtn), JSON.stringify({ predBtn: it.predBtn }));
    }
    // issue #46: accessibilita' — ruoli/etichette ARIA
    const aria = await page.evaluate(() => {
      const has = (id) => { const el = document.getElementById(id); return !!(el && (el.getAttribute('aria-label') || el.textContent.trim())); };
      return {
        dialog: document.getElementById('overlay').getAttribute('role') === 'dialog' && document.getElementById('overlay').getAttribute('aria-modal') === 'true',
        sfidaDialog: document.getElementById('sfida').getAttribute('role') === 'dialog' && !!document.getElementById('sfida').getAttribute('aria-label'),
        labels: ['btn-help','btn-menu','sfida-hud-pause','cellpanel-close','evolvepanel-close','chronpanel-close','sfida-close','btn-sound','btn-photo','btn-grid','btn-evolve','btn-chron','btn-follow'].every(has),
        tabs: ['ov-tab-bioma','ov-tab-sfida'].every(id => document.getElementById(id).getAttribute('aria-controls')) && document.getElementById('ov-bioma').getAttribute('role') === 'tabpanel',
        panels: ['cellpanel','evolvepanel','chronpanel'].every(id => document.getElementById(id).getAttribute('role') === 'region' && document.getElementById(id).getAttribute('aria-labelledby')),
        canvases: document.getElementById('spark').getAttribute('role') === 'img' && !!document.getElementById('minimap').getAttribute('aria-label'),
        toast: document.getElementById('toast').getAttribute('role') === 'status' && document.getElementById('toast').getAttribute('aria-live') === 'polite',
        seed: document.getElementById('stat-seed').getAttribute('role') === 'button' && document.getElementById('stat-seed').tabIndex === 0,
      };
    });
    ok('A: ARIA e ruoli (dialog, label, tabpanel, region, live, seed)', Object.values(aria).every(Boolean), JSON.stringify(aria));
    const contrast = await page.evaluate(() => {
      const parse = s => (s.match(/\d+/g) || []).map(Number);
      const lum = ([r,g,b]) => { const c=[r,g,b].map(v=>{ v/=255; return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4); }); return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2]; };
      const fg = parse(getComputedStyle(document.querySelector('#hud .sub')).color);
      const bg = [35, 56, 69];
      const a = lum(fg), b = lum(bg);
      return { ratio: (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05), fg };
    });
    ok('A: contrasto HUD attenuato >= 4.5:1', contrast.ratio >= 4.5, JSON.stringify(contrast));
    // scorciatoie pannelli + focus nelle modali
    await page.keyboard.press('KeyE'); await wait(200);
    ok('A: E apre la dashboard (aria-expanded)', await page.evaluate(() =>
      document.getElementById('evolvepanel').classList.contains('show') &&
      document.getElementById('btn-evolve').getAttribute('aria-expanded') === 'true'));
    await page.keyboard.press('KeyE'); await wait(150);
    await page.keyboard.press('KeyC'); await wait(200);
    ok('A: C apre la cronaca (aria-expanded)', await page.evaluate(() =>
      document.getElementById('chronpanel').classList.contains('show') &&
      document.getElementById('btn-chron').getAttribute('aria-expanded') === 'true'));
    await page.keyboard.press('KeyC'); await wait(150);
    await page.keyboard.press('KeyK'); await wait(250);
    ok('A: K apre la Sfida con focus nel dialog', await page.evaluate(() =>
      document.getElementById('sfida').classList.contains('show') &&
      document.getElementById('mode-calibra').getAttribute('aria-pressed') === 'true' &&
      document.getElementById('sfida').contains(document.activeElement)));
    await page.keyboard.press('Escape'); await wait(200);
    ok('A: ESC chiude la Sfida e ripristina Osserva', await page.evaluate(() =>
      !document.getElementById('sfida').classList.contains('show') &&
      document.getElementById('mode-osserva').getAttribute('aria-pressed') === 'true'));
    await page.focus('#btn-help');
    await page.keyboard.press('KeyH'); await wait(200);
    ok('A: H apre la guida e porta il focus sulla tab attiva', await page.evaluate(() =>
      document.getElementById('overlay').classList.contains('show') &&
      document.getElementById('overlay').contains(document.activeElement) &&
      document.querySelector('.ov-tab.active') === document.activeElement));
    await page.keyboard.press('ArrowRight'); await wait(120);
    ok('A: frecce cambiano tab della guida', await page.evaluate(() =>
      document.getElementById('ov-tab-sfida').classList.contains('active') &&
      document.getElementById('ov-tab-sfida').getAttribute('aria-selected') === 'true'));
    await page.evaluate(() => {
      const ov = document.getElementById('overlay');
      const list = [...ov.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(e => e.getClientRects().length > 0);
      list[list.length - 1].focus();
    });
    await page.keyboard.press('Tab'); await wait(80);
    ok('A: Tab cicla dentro la guida (focus trap)', await page.evaluate(() =>
      document.getElementById('overlay').contains(document.activeElement) &&
      document.activeElement.id === 'ov-tab-bioma'));
    await page.keyboard.press('Escape'); await wait(200);
    ok('A: ESC chiude la guida e ripristina il focus', await page.evaluate(() =>
      !document.getElementById('overlay').classList.contains('show') &&
      document.activeElement === document.getElementById('btn-help')));
    const pausedBefore = await page.evaluate(() => window.__bioma.ST.paused);
    await page.focus('#btn-help');
    await page.keyboard.press('Space'); await wait(200);
    const spaceRes = await page.evaluate(() => ({
      paused: window.__bioma.ST.paused,
      help: document.getElementById('overlay').classList.contains('show'),
    }));
    ok('A: Spazio su un pulsante focusato attiva il pulsante (non la pausa)', spaceRes.help && spaceRes.paused === pausedBefore, JSON.stringify(spaceRes));
    await page.keyboard.press('Escape'); await wait(150);
    await page.focus('#speed');
    await page.keyboard.press('KeyC'); await wait(150);
    ok('A: scorciatoie ignorate quando il focus e\' su un controllo', await page.evaluate(() =>
      !document.getElementById('chronpanel').classList.contains('show')));
    await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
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
    await page.waitForFunction(t0 => window.__bioma.ST.simT > t0, { timeout: 6000 }, info.t).catch(() => {});
    const t1 = await page.evaluate(() => window.__bioma.ST.simT);
    ok('D: la simulazione sul server avanza', t1 > info.t, `simT ${info.t.toFixed(1)} -> ${t1.toFixed(1)}`);
    await page.close();
  }

  // ---- E) accessibilita': reduced-motion + target touch mobile ----
  {
    const page = await newPage();
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.goto(`http://127.0.0.1:${PORT}/?solo=1&seed=7`, { waitUntil: 'networkidle0' });
    await page.waitForFunction('window.__bioma && window.__bioma.ST');
    await wait(600);
    const rm = await page.evaluate(() => {
      const cs = getComputedStyle(document.getElementById('toast'));
      const dur = (cs.transitionDuration || '0s').split(',').map(s => parseFloat(s) || 0);
      return {
        damping: window.__bioma.controls.enableDamping,
        reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
        motion: Math.max(...dur),
      };
    });
    ok('E: reduced-motion disattiva damping e transizioni', rm.reduced && rm.damping === false && rm.motion <= 0.01, JSON.stringify(rm));
    await page.keyboard.press('KeyE'); await wait(200);
    const touch = await page.evaluate(() => {
      const r = id => document.getElementById(id).getBoundingClientRect();
      const tabs = [...document.querySelectorAll('#evolve-tabs-species button')].map(b => b.getBoundingClientRect().height);
      const q = r('quality-select'), l = r('lang-select'), fold = r('evolvepanel-fold'), close = r('evolvepanel-close');
      return { fold: [fold.width, fold.height], close: [close.width, close.height], tab: Math.min(...tabs), q: q.height, l: l.height };
    });
    ok('E: target touch >= 34px (pannello/fold/close, tab, select)',
      touch.fold[0] >= 34 && touch.fold[1] >= 34 && touch.close[0] >= 34 && touch.close[1] >= 34 &&
      touch.tab >= 34 && touch.q >= 34 && touch.l >= 34, JSON.stringify(touch));
    await page.tap('#btn-menu'); await wait(150);
    const menu = await page.evaluate(() => ({
      exp: document.getElementById('btn-menu').getAttribute('aria-expanded'),
      label: document.getElementById('btn-menu').getAttribute('aria-label'),
    }));
    ok('E: menu mobile aria-expanded e aria-label', menu.exp === 'true' && /Chiudi/.test(menu.label), JSON.stringify(menu));
    await page.close();
  }

  // ---- F) Sfida in EN: motivo gate, hint e HUD tradotti (issue #47) ----
  {
    const page = await newPage();
    await page.goto(`http://127.0.0.1:${PORT}/?solo=1&seed=7`, { waitUntil: 'networkidle0' });
    await page.waitForFunction('window.__bioma && window.__bioma.ST');
    await wait(600);
    await page.select('#lang-select', 'en');
    await wait(250);
    await page.click('#mode-calibra');
    await wait(250);
    const setupEn = await page.evaluate(() => document.getElementById('sfida-body').textContent);
    ok('F: setup Sfida in EN', /Choose scenario/.test(setupEn) && /Calibration knobs|Prey0|Starting prey/.test(setupEn));
    await page.click('#sfida-body #sf-start');
    await wait(400);
    // accorcia la durata della run di prova: finishRun valuta con i campioni reali
    const ended = await page.evaluate(async () => {
      const st = window.__sfida && window.__sfida.state();
      if (!st) return { error: 'no state' };
      st.scenario.durata = 1;
      await new Promise(r => setTimeout(r, 1400));
      const body = document.getElementById('sfida-body').textContent;
      const gate = document.querySelector('.sf-gate') ? document.querySelector('.sf-gate').textContent : '';
      const hints = [...document.querySelectorAll('.sf-hints li')].map(li => li.textContent);
      return { phase: st.phase, body, gate, hints };
    });
    const badIt = /\b(prede|predatori|necrofagi|decompositori|Troppa|Troppi|abbassa|alza|Nessun problema|sopravvivenza|Rete viva fragile|Run non valutata)\b/i;
    ok('F: risultato Sfida in EN tradotto (gate + hint)', ended.phase === 'ended' && /Survival passed/.test(ended.gate) &&
      ended.hints.length > 0 && ended.hints.every(h => !badIt.test(h)),
      JSON.stringify({ gate: ended.gate, hints: ended.hints }));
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
