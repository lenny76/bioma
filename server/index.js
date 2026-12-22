// Server del bioma: esegue la simulazione headless (sim.js/entities.js), la persiste
// su disco (data/world.json) e la trasmette ai client via WebSocket. Il client è solo
// un renderer: non simula, riceve snapshot e manda comandi (pausa, velocità, reset...).
// Avvio: node server/index.js   (PORT env opzionale, default 3000)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

import { setSeed, getSeed, getRngState, setRngState, urlSeed, clamp, WATER_Y } from '../js/config.js';
import { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses } from '../js/state.js';
import { seed, clearWorld, Cell, Food, Carcass, setIdFloor } from '../js/entities.js';
import { resetSim } from '../js/sim.js';
import { applyCommand, runSimTicks } from '../js/host.js';
import { initTerrain, heightAt } from '../js/terrain.js';
import { fxQueue } from '../js/fx.js';
import { chronAll, chronVersion } from '../js/chronicle.js';

const here = path.dirname(fileURLToPath(import.meta.url));   // server/
const projRoot = path.dirname(here);                          // root del progetto
// BIOMA_DATA: cartella dati isolata per test/scratch (default: data)
const dataDir = process.env.BIOMA_DATA ? path.resolve(process.env.BIOMA_DATA) : path.join(projRoot, 'data');
const saveFile = path.join(dataDir, 'world.json');
const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
const TICK_MS = 100;          // 10 tick/s di simulazione
const SAVE_EVERY_MS = 30000;  // autosave su disco
const KINDS = ['prey', 'pred', 'dec', 'scav'];   // kind cella validi (specchio dell'okCell del client)

fs.mkdirSync(dataDir, { recursive: true });

/* ---------- persistenza su disco ---------- */
function serialize() {
  const cell = c => ({ id: c.id, k: c.kind, x: c.x, z: c.z, e: c.energy, i: c.inf, h: c.heading, a: c.age, th: c.thirst, t: c.t });
  return {
    v: 8,                       // v8: idratazione issue #11 (sete thirst per cella + ST.thirsty; save v7 e precedenti scartati -> nuovo mondo)
    seed: getSeed(),
    rngState: getRngState(),
    st: {
      simT: ST.simT, seasonIdx: ST.seasonIdx, seasonBlend: ST.seasonBlend,
      storms: ST.storms, fires: ST.fires, generation: ST.generation, mutations: ST.mutations,
      kills: ST.kills, starved: ST.starved, aged: ST.aged, thirsty: ST.thirsty, speed: ST.speed,
      storm: ST.storm ? { type: ST.storm.type, t: ST.storm.t, dur: ST.storm.dur, wind: ST.storm.wind } : null,
      wxNext: ST.wxNext ? { at: ST.wxNext.at, type: ST.wxNext.type, soon: !!ST.wxNext.soon } : null,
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
  if (d.v !== 8) return false;                 // save di una versione precedente (pre-idratazione / pre-senescenza / mondo più piccolo / terreno pre-issue #8ter): lo scarta
  const num = (v, def) => (typeof v === 'number' && isFinite(v)) ? v : def;
  const st = d.st;
  clearWorld();
  if (d.seed) { setSeed(d.seed >>> 0); ST.seed = getSeed(); initTerrain(getSeed()); }   // il mondo procedurale segue il seed del save
  ST.simT = num(st.simT, ST.simT);
  ST.seasonIdx = Math.min(3, Math.max(0, num(st.seasonIdx, 0) | 0));
  ST.seasonBlend = Math.min(1, Math.max(0, num(st.seasonBlend, 1)));
  ST.storms = num(st.storms, 0) | 0; ST.fires = num(st.fires, 0) | 0; ST.generation = num(st.generation, 0) | 0;
  ST.mutations = num(st.mutations, 0) | 0; ST.kills = num(st.kills, 0) | 0; ST.starved = num(st.starved, 0) | 0;
  ST.aged = num(st.aged, 0) | 0;
  ST.thirsty = num(st.thirsty, 0) | 0;         // #11: morti per disidratazione
  ST.speed = num(st.speed, 1) > 0 ? num(st.speed, 1) : 1;
  ST.storm = (st.storm && isFinite(st.storm.t)) ? { type: typeof st.storm.type === 'string' ? st.storm.type : 'storm', t: +st.storm.t, dur: num(st.storm.dur, 20), wind: num(st.storm.wind, 0) } : null;
  // meteo programmato (telegraph): compat di default — save senza wxNext -> null,
  // updateWeather riprogramma al tick successivo (nessun bump di versione del save)
  ST.wxNext = (st.wxNext && isFinite(st.wxNext.at)) ? { at: +st.wxNext.at, type: typeof st.wxNext.type === 'string' ? st.wxNext.type : 'storm', soon: !!st.wxNext.soon } : null;
  let maxId = 0;
  const restore = (src, list) => {
    for (const c of (Array.isArray(src) ? src : [])) {
      if (!c || !isFinite(c.x) || !isFinite(c.z) || !KINDS.includes(c.k)) continue;   // kind invalido (save corrotto): cella fantasma evitata, come l'okCell del client
      const cell = new Cell(c.x, c.z, c.k, (c.t && typeof c.t === 'object') ? c.t : undefined);
      cell.energy = isFinite(c.e) ? c.e : cell.energy;
      if (isFinite(c.i)) cell.inf = c.i;       // infezione residua (save v3 senza `i` -> 0 = sano)
      if (isFinite(c.h)) cell.heading = c.h;
      if (isFinite(c.a)) cell.age = c.a;       // #10: età vissuta (save senza `a` -> 0 = neonato)
      // #11: sete (save senza `th` -> 0 = idratata); clamp difensivo come i
      // trait: un th manomesso fuori [0,1] non deve dare morte istantanea né sete eterna.
      if (isFinite(c.th)) cell.thirst = clamp(c.th, 0, 1);
      if (c.id) { cell.id = c.id; if (c.id > maxId) maxId = c.id; }
      list.push(cell);
    }
  };
  restore(d.prey, preyCells); restore(d.pred, predCells); restore(d.dec, decCells); restore(d.scav, scavCells);
  for (const f of (Array.isArray(d.food) ? d.food : [])) {
    if (!f || !isFinite(f.x) || !isFinite(f.z)) continue;
    if (heightAt(f.x, f.z) <= WATER_Y + 0.3) continue;   // cibo in acqua (save corrotto): irraggiungibile — si scarta come il client
    const food = new Food(f.x, f.z);
    if (f.id) { food.id = f.id; if (f.id > maxId) maxId = f.id; }
    foodList.push(food);
  }
  for (const k of (Array.isArray(d.carc) ? d.carc : [])) {
    if (!k || !isFinite(k.x) || !isFinite(k.z)) continue;
    if (heightAt(k.x, k.z) <= WATER_Y + 0.3) continue;   // carcassa in acqua: si scarta come il client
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
// cronaca: anello effimero allegato allo snapshot SOLO quando cambia (version)
// o su richiesta (primo client: snapshot(true)) — ~5KB al cambio, non a 10Hz.
let chronSentVer = -1;
function snapshot(full = false) {
  const fx = fxQueue.splice(0, fxQueue.length);   // eventi visivi prodotti dall'ultimo tick
  const cell = c => ({ id: c.id, k: c.kind, x: c.x, z: c.z, e: c.energy, i: c.inf, h: c.heading, a: c.age, th: c.thirst, t: c.t });
  const withChron = full || chronVersion() !== chronSentVer;
  if (withChron) chronSentVer = chronVersion();
  return {
    st: {
      simT: ST.simT, seasonIdx: ST.seasonIdx, seasonBlend: ST.seasonBlend,
      paused: ST.paused, speed: ST.speed,
      storms: ST.storms, fires: ST.fires, generation: ST.generation, mutations: ST.mutations,
      kills: ST.kills, starved: ST.starved, aged: ST.aged, thirsty: ST.thirsty, seed: ST.seed,
      storm: ST.storm ? { type: ST.storm.type, t: ST.storm.t, dur: ST.storm.dur, wind: ST.storm.wind } : null,
      wxNext: ST.wxNext ? { at: ST.wxNext.at, type: ST.wxNext.type, soon: !!ST.wxNext.soon } : null,
      // il fuoco è transiente (8-16s): si trasmette ma non si persiste su disco
      fire: ST.fire ? { x: ST.fire.x, z: ST.fire.z, r: ST.fire.r, t: ST.fire.t, dur: ST.fire.dur } : null,
      saved: fs.existsSync(saveFile),
    },
    avg: ST.avg,
    prey: preyCells.map(cell), pred: predCells.map(cell), dec: decCells.map(cell), scav: scavCells.map(cell),
    food: foodList.map(f => ({ id: f.id, x: f.x, z: f.z })),
    carc: carcasses.map(k => ({ id: k.id, x: k.x, z: k.z, life: k.life, hue: k.hue })),
    fx,
    ...(withChron ? { chron: chronAll() } : {}),
  };
}
const wss = new WebSocketServer({ noServer: true });
function broadcast() {
  // Nessun client connesso: salta la serializzazione del mondo (~6k entità ×
  // 10/s = GC + CPU sprecati in headless) e drena la coda fx perché non cresca
  // all'infinito (gli eventi sono transienti: il primo client riceve lo snapshot
  // completo alla connessione, non gli fx vecchi).
  if (wss.clients.size === 0) { fxQueue.length = 0; return; }
  const msg = JSON.stringify(snapshot());
  for (const cl of wss.clients) if (cl.readyState === 1) { try { cl.send(msg); } catch {} }
}

/* ---------- comandi dal client (logica in js/host.js, condivisa col client solo) ---------- */
function handleCommand(m) {
  const isReset = m && m.cmd === 'reset';
  // save/load iniettati: il server persiste su disco, il client solo sul localStorage
  applyCommand(m, { save: saveDisk, load: () => { if (loadDisk()) worldPersisted = true; /* il broadcast successivo porta il mondo ricaricato */ } });
  if (isReset) console.log(`[reset] nuovo mondo #${getSeed()}`);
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
  initTerrain(getSeed());   // mondo procedurale nuovo per questo seed (terreno/fiumi/biomi)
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
  if (req.url === '/ws') {
    // il vero upgrade WebSocket è gestito da server.on('upgrade'); un GET plain
    // (senza header Upgrade) altrimenti resterebbe appeso (niente res.end) -> 426.
    if (req.headers.upgrade) return;
    res.writeHead(426, { 'Content-Type': 'text/plain' }); res.end('Upgrade required: WebSocket only');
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
  try { ws.send(JSON.stringify(snapshot(true))); } catch {}   // full: il nuovo client riceve l'anello cronaca
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    handleCommand(m);
  });
});

/* ---------- loop di simulazione ---------- */
function tick() {
  if (!ST.paused) runSimTicks((TICK_MS / 1000) * ST.speed);   // secondi di sim per tick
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