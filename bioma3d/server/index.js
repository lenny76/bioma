// Server del bioma: esegue la simulazione headless (sim.js/entities.js), la persiste
// su disco (data/world.json) e la trasmette ai client via WebSocket. Il client è solo
// un renderer: non simula, riceve snapshot e manda comandi (pausa, velocità, reset...).
// Avvio: node server/index.js   (PORT env opzionale, default 3000)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

import { setSeed, getSeed, getRngState, setRngState, urlSeed } from '../js/config.js';
import { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses } from '../js/state.js';
import { seed, clearWorld, spawnOnLand, Cell, Food, Carcass, setIdFloor } from '../js/entities.js';
import { sim, resetSim, startStorm, startFire, startOutbreak } from '../js/sim.js';
import { fxQueue } from '../js/fx.js';

const here = path.dirname(fileURLToPath(import.meta.url));   // server/
const projRoot = path.dirname(here);                          // bioma3d/
// BIOMA_DATA: cartella dati isolata per test/scratch (default: bioma3d/data)
const dataDir = process.env.BIOMA_DATA ? path.resolve(process.env.BIOMA_DATA) : path.join(projRoot, 'data');
const saveFile = path.join(dataDir, 'world.json');
const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
const TICK_MS = 100;          // 10 tick/s di simulazione
const SUB_DT = 0.05;          // passo max per sub-tick (physics stabile)
const SAVE_EVERY_MS = 30000;  // autosave su disco

fs.mkdirSync(dataDir, { recursive: true });

/* ---------- persistenza su disco ---------- */
function serialize() {
  const cell = c => ({ id: c.id, k: c.kind, x: c.x, z: c.z, e: c.energy, i: c.inf, h: c.heading, t: c.t });
  return {
    v: 3,                       // v3: necrofagi (save v2 scartati -> nuovo seed)
    seed: getSeed(),
    rngState: getRngState(),
    st: {
      simT: ST.simT, seasonIdx: ST.seasonIdx, seasonBlend: ST.seasonBlend,
      storms: ST.storms, fires: ST.fires, generation: ST.generation, mutations: ST.mutations,
      kills: ST.kills, starved: ST.starved, speed: ST.speed,
      storm: ST.storm ? { type: ST.storm.type, t: ST.storm.t, dur: ST.storm.dur, wind: ST.storm.wind } : null,
    },
    prey: preyCells.map(cell), pred: predCells.map(cell), dec: decCells.map(cell), scav: scavCells.map(cell),
    food: foodList.map(f => ({ id: f.id, x: f.x, z: f.z })),
    carc: carcasses.map(k => ({ id: k.id, x: k.x, z: k.z, life: k.life, hue: k.hue })),
  };
}
// worldPersisted: in questo avvio un mondo valido è stato caricato dal disco o salvato.
// Finché è false il mondo è "nuovo" e ?seed= dall'URL lo genera col seed scelto.
let worldPersisted = false;
function saveDisk() {
  try { fs.writeFileSync(saveFile, JSON.stringify(serialize())); worldPersisted = true; }
  catch (e) { console.error('[save]', e.message); }
}
function loadDisk() {
  if (!fs.existsSync(saveFile)) return false;
  let d;
  try { d = JSON.parse(fs.readFileSync(saveFile, 'utf8')); } catch { return false; }
  if (!d || typeof d !== 'object' || !d.st) return false;
  if (d.v !== 3) return false;                 // save di una versione precedente (mondo più piccolo / senza necrofagi): lo scarta
  const num = (v, def) => (typeof v === 'number' && isFinite(v)) ? v : def;
  const st = d.st;
  clearWorld();
  if (d.seed) { setSeed(d.seed >>> 0); ST.seed = getSeed(); }
  ST.simT = num(st.simT, ST.simT);
  ST.seasonIdx = Math.min(3, Math.max(0, num(st.seasonIdx, 0) | 0));
  ST.seasonBlend = Math.min(1, Math.max(0, num(st.seasonBlend, 1)));
  ST.storms = num(st.storms, 0) | 0; ST.fires = num(st.fires, 0) | 0; ST.generation = num(st.generation, 0) | 0;
  ST.mutations = num(st.mutations, 0) | 0; ST.kills = num(st.kills, 0) | 0; ST.starved = num(st.starved, 0) | 0;
  ST.speed = num(st.speed, 1) > 0 ? num(st.speed, 1) : 1;
  ST.storm = (st.storm && isFinite(st.storm.t)) ? { type: typeof st.storm.type === 'string' ? st.storm.type : 'storm', t: +st.storm.t, dur: num(st.storm.dur, 20), wind: num(st.storm.wind, 0) } : null;
  let maxId = 0;
  const restore = (src, list) => {
    for (const c of (Array.isArray(src) ? src : [])) {
      if (!c || !isFinite(c.x) || !isFinite(c.z)) continue;
      const cell = new Cell(c.x, c.z, c.k, (c.t && typeof c.t === 'object') ? c.t : undefined);
      cell.energy = isFinite(c.e) ? c.e : cell.energy;
      if (isFinite(c.i)) cell.inf = c.i;       // infezione residua (save v3 senza `i` -> 0 = sano)
      if (isFinite(c.h)) cell.heading = c.h;
      if (c.id) { cell.id = c.id; if (c.id > maxId) maxId = c.id; }
      list.push(cell);
    }
  };
  restore(d.prey, preyCells); restore(d.pred, predCells); restore(d.dec, decCells); restore(d.scav, scavCells);
  for (const f of (Array.isArray(d.food) ? d.food : [])) {
    if (!f || !isFinite(f.x) || !isFinite(f.z)) continue;
    const food = new Food(f.x, f.z);
    if (f.id) { food.id = f.id; if (f.id > maxId) maxId = f.id; }
    foodList.push(food);
  }
  for (const k of (Array.isArray(d.carc) ? d.carc : [])) {
    if (!k || !isFinite(k.x) || !isFinite(k.z)) continue;
    const carc = new Carcass(k.x, k.z, isFinite(k.hue) ? k.hue : 40);
    carc.life = num(k.life, 0);
    if (k.id) { carc.id = k.id; if (k.id > maxId) maxId = k.id; }
    carcasses.push(carc);
  }
  setIdFloor(maxId);                 // il contatore id non entra in collisione coi salvataggi
  if (typeof d.rngState === 'number' && isFinite(d.rngState)) setRngState(d.rngState | 0);
  return true;
}

/* ---------- snapshot per i client ---------- */
function snapshot() {
  const fx = fxQueue.splice(0, fxQueue.length);   // eventi visivi prodotti dall'ultimo tick
  const cell = c => ({ id: c.id, k: c.kind, x: c.x, z: c.z, e: c.energy, i: c.inf, h: c.heading, t: c.t });
  return {
    st: {
      simT: ST.simT, seasonIdx: ST.seasonIdx, seasonBlend: ST.seasonBlend,
      paused: ST.paused, speed: ST.speed,
      storms: ST.storms, fires: ST.fires, generation: ST.generation, mutations: ST.mutations,
      kills: ST.kills, starved: ST.starved, seed: ST.seed,
      storm: ST.storm ? { type: ST.storm.type, t: ST.storm.t, dur: ST.storm.dur, wind: ST.storm.wind } : null,
      // il fuoco è transiente (8-16s): si trasmette ma non si persiste su disco
      fire: ST.fire ? { x: ST.fire.x, z: ST.fire.z, r: ST.fire.r, t: ST.fire.t, dur: ST.fire.dur } : null,
      saved: fs.existsSync(saveFile),
    },
    avg: ST.avg,
    prey: preyCells.map(cell), pred: predCells.map(cell), dec: decCells.map(cell), scav: scavCells.map(cell),
    food: foodList.map(f => ({ id: f.id, x: f.x, z: f.z })),
    carc: carcasses.map(k => ({ id: k.id, x: k.x, z: k.z, life: k.life, hue: k.hue })),
    fx,
  };
}
const wss = new WebSocketServer({ noServer: true });
function broadcast() {
  const msg = JSON.stringify(snapshot());
  for (const cl of wss.clients) if (cl.readyState === 1) { try { cl.send(msg); } catch {} }
}

/* ---------- comandi dal client ---------- */
function applyCommand(m) {
  if (!m || typeof m !== 'object') return;
  switch (m.cmd) {
    case 'pause': ST.paused = !!m.v; break;
    case 'speed': if (typeof m.v === 'number' && m.v > 0) ST.speed = m.v; break;
    case 'storm': startStorm(typeof m.type === 'string' ? m.type : undefined); break;
    case 'fire': startFire(); break;
    case 'disease': startOutbreak(); break;
    case 'food':
      for (let i = 0; i < 40; i++) { const p = spawnOnLand(); foodList.push(new Food(p.x, p.z)); }
      break;
    case 'pred': { const p = spawnOnLand(); predCells.push(new Cell(p.x, p.z, 'pred')); } break;
    case 'scav': { const p = spawnOnLand(); scavCells.push(new Cell(p.x, p.z, 'scav')); } break;
    // restart del mondo: seed richiesto (m.v, 1..0xffffffff) o casuale.
    // saveDisk immediato: al riavvio del server si riparte da questo mondo,
    // non da quello vecchio.
    case 'reset': {
      let v = (typeof m.v === 'number' && m.v >= 1 && m.v <= 0xffffffff) ? (m.v >>> 0) : 0;
      if (!v) v = ((Date.now() ^ (Math.random() * 0x100000000)) >>> 0) || 1;
      setSeed(v);
      resetSim();
      saveDisk();
      console.log(`[reset] nuovo mondo — seed #${v}`);
    } break;
    case 'seed': { const v = m.v >>> 0; if (v >= 1 && v <= 0xffffffff) { setSeed(v); resetSim(); } } break;
    case 'save': saveDisk(); break;
    case 'reload': if (loadDisk()) { worldPersisted = true; /* il broadcast successivo porta il mondo ricaricato */ } break;
  }
}

/* ---------- seed da URL: solo primo avvio ---------- */
// ?seed=N (da richiesta HTTP o upgrade WS) genera un mondo nuovo con quel seed
// SOLO se in questo avvio non c'è ancora un mondo persistito: "scelgo un seed
// e viene generato". Se il mondo persiste il parametro è ignorato (il mondo
// continua; per ricominciare da zero c'è il comando reset).
let urlSeedUsed = false;
function applyUrlSeed(rawUrl) {
  if (urlSeedUsed || worldPersisted) return;
  const v = urlSeed(rawUrl);
  if (!v) return;
  setSeed(v);
  resetSim();
  urlSeedUsed = true;
  console.log(`[seed] primo avvio: mondo nuovo da URL #${v}`);
}

/* ---------- static file server (client) ---------- */
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.glb': 'model/gltf-binary',
};
// serve dist/ se buildato, altrimenti i file sorgente del progetto (index.html + importmap)
function staticBase() {
  return fs.existsSync(path.join(projRoot, 'dist', 'index.html')) ? path.join(projRoot, 'dist') : projRoot;
}
function serveStatic(req, res) {
  const url = (req.url || '/').split('?')[0];
  let p = url === '/' ? '/index.html' : url;
  const file = path.join(staticBase(), path.normalize(p));
  if (!file.startsWith(staticBase())) { res.writeHead(403); return res.end('forbidden'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
}

const server = http.createServer((req, res) => {
  applyUrlSeed(req.url);                          // ?seed=honored solo al primo avvio
  if (req.url === '/ws' || (req.headers.upgrade && req.url === '/ws')) {
    // gestito dal WebSocketServer via upgrade
    return;
  }
  serveStatic(req, res);
});
server.on('upgrade', (req, socket, head) => {
  applyUrlSeed(req.url);                          // idem se il seed arriva sull'upgrade WS
  const url = (req.url || '').split('?')[0];
  if (url !== '/ws') { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
});

wss.on('connection', ws => {
  try { ws.send(JSON.stringify(snapshot())); } catch {}
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    applyCommand(m);
  });
});

/* ---------- loop di simulazione ---------- */
function tick() {
  if (!ST.paused) {
    let rem = (TICK_MS / 1000) * ST.speed;     // secondi di sim per tick
    while (rem > 0) { const step = Math.min(SUB_DT, rem); sim(step); rem -= step; }
  }
  broadcast();
}

/* ---------- avvio ---------- */
worldPersisted = loadDisk();                    // mondo persistente o nuovo
if (!worldPersisted) seed();
const simTimer = setInterval(tick, TICK_MS);
const saveTimer = setInterval(saveDisk, SAVE_EVERY_MS);
server.listen(PORT, () => console.log(`[bioma] server :${PORT} — client su /  ws su /ws`));

function shutdown() {
  clearInterval(simTimer); clearInterval(saveTimer);
  saveDisk();
  try { wss.close(); server.close(); } catch {}
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);