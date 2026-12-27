// Client di rete: si connette al server di simulazione, riconcilia gli snapshot nel
// mondo locale (entity con id stabili -> le view non vengono ricreate) e invia comandi.
// Con server il client NON simula: le posizioni arrivano dal server e vengono
// interpolate localmente. Senza server (o con ?solo) parte la modalità solo: la
// simulazione gira nel browser con lo stesso motore del server (js/host.js).
import { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses } from './state.js';
import { fxQueue, FX_CAP } from './fx.js';
import { stormCellFields } from './savefmt.js';
import { heightAt, initTerrain } from './terrain.js';
import { applyCommand, runSimTicks } from './host.js';
import { hasSaved, loadState, saveState } from './persistence.js';
import { seed } from './entities.js';
import { resetSim } from './sim.js';
import { chronReplace } from './chronicle.js';
import { setSeed, getSeed, urlSeed } from './config.js';

export let connected = false;
export let solo = false;
let ws = null;
let wsFails = 0;
const soloCtx = { save: saveState, load: () => loadState() };

const maps = { prey: new Map(), pred: new Map(), dec: new Map(), scav: new Map(), food: new Map(), carc: new Map() };

export function wsUrl() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws`;
}

export function connect() {
  const params = new URLSearchParams(location.search);
  if (params.has('solo')) { startSolo('?solo'); return; }
  // da file:// non c'è alcun server: la simulazione parte subito nel browser
  if (location.protocol === 'file:') { startSolo('file://'); return; }
  if (ws || solo) return;
  ws = new WebSocket(wsUrl());
  // un tentativo fallito conta UNA volta (error e/o close, a seconda del browser)
  let counted = false;
  const fail = () => {
    wsFails++;
    // il server può riavviare: riprova da solo (backoff fisso). Dopo 2 fallimenti
    // consecutivi (es. hosting statico senza server) -> modalità solo.
    if (wsFails >= 2) startSolo('server non raggiungibile');
    else setTimeout(connect, 2000);
  };
  ws.onopen = () => { wsFails = 0; connected = true; };
  ws.onerror = () => { connected = false; if (!counted) { counted = true; fail(); } };
  ws.onclose = () => {
    connected = false; ws = null;
    if (!counted) { counted = true; fail(); }
  };
  ws.onmessage = e => {
    let d; try { d = JSON.parse(e.data); } catch { return; }
    applySnapshot(d);
  };
}

/* ---------- modalità solo: la simulazione vive nel browser ----------
   Avvio: stato salvato in localStorage, altrimenti ?seed= (mondo nuovo) o seed casuale.
   Loop identico al server (10 tick/s). x/z sono le celle vere (AI/balance le
   leggono): il rendering usa rx/rz, ease verso x/z da interpolate() (vedi lì) —
   niente reconcile (meccanismo da snapshot), ma il moto resta smooth a 60fps. */
export function startSolo(reason) {
  if (solo) return;
  solo = true;
  connected = false;
  if (ws) { try { ws.close(); } catch {} ws = null; }
  if (!loadState()) {
    const v = urlSeed(location.href);
    // ?seed=: mondo nuovo — initTerrain rigenera terreno/fiumi/biomi per quel
    // seed (idempotente: se config.js ha già risolto lo stesso seed è un no-op)
    if (v) { setSeed(v); initTerrain(getSeed()); resetSim(); } else seed();
  }
  ST.saved = hasSaved();
  setInterval(() => { if (!ST.paused) runSimTicks((100 / 1000) * ST.speed); }, 100);
  console.log('[bioma] modalità solo: simulazione locale nel browser' + (reason ? ` (${reason})` : ''));
}

export function send(cmd) {
  if (solo) {
    applyCommand(cmd, soloCtx);
    if (cmd && (cmd.cmd === 'save' || cmd.cmd === 'reload' || cmd.cmd === 'reset')) ST.saved = hasSaved();
    return;
  }
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(cmd));
}

/* ---------- proxy entità (campi letti dalla view) ---------- */
function makeCell(s) {
  const isPred = s.k === 'pred', isDec = s.k === 'dec', isScav = s.k === 'scav';
  const t = s.t || {};
  const p = { id: s.id, kind: s.k, isPred, isDec, isScav, x: s.x, z: s.z, tx: s.x, tz: s.z,
    energy: s.e, inf: s.i || 0, heading: s.h, age: s.a || 0, t, dead: false };   // #10: age (pannello)
  p.thirst = Math.min(1, Math.max(0, s.th || 0));   // #11: sete (pannello; clamp difensivo)
  p.stam = Math.min(1, Math.max(0, Number.isFinite(s.st) ? s.st : 1));   // stamina fuga (pannello)
  p.r = 1.4 * (t.size || 1);
  return p;
}
function makeFood(s) { return { id: s.id, x: s.x, z: s.z, y: heightAt(s.x, s.z) + 0.6 }; }
function makeCarc(s) { return { id: s.id, x: s.x, z: s.z, life: s.life || 0, hue: s.hue }; }

/* ---------- riconciliazione snapshot -> mondo ---------- */
function reconcileCells(list, arr, map) {
  const seen = new Set();
  for (const s of list) {
    seen.add(s.id);
    let p = map.get(s.id);
    if (!p) { p = makeCell(s); map.set(s.id, p); arr.push(p); }
    else { p.tx = s.x; p.tz = s.z; p.energy = s.e; p.inf = s.i || 0; p.heading = s.h; p.age = s.a || 0; p.thirst = Math.min(1, Math.max(0, s.th || 0)); if (Number.isFinite(s.st)) p.stam = Math.min(1, Math.max(0, s.st)); }
  }
  for (let i = arr.length - 1; i >= 0; i--) {
    if (!seen.has(arr[i].id)) { arr[i].dead = true; map.delete(arr[i].id); arr.splice(i, 1); }
  }
}
function reconcileStatic(list, arr, map, make) {
  const seen = new Set();
  for (const s of list) {
    seen.add(s.id);
    let p = map.get(s.id);
    if (!p) { p = make(s); map.set(s.id, p); arr.push(p); }
    else { p.x = s.x; p.z = s.z; if ('life' in s) p.life = s.life; }
  }
  for (let i = arr.length - 1; i >= 0; i--) {
    if (!seen.has(arr[i].id)) { map.delete(arr[i].id); arr.splice(i, 1); }
  }
}

function applySnapshot(d) {
  const st = d.st || {};
  ST.simT = st.simT ?? ST.simT;
  ST.seasonIdx = st.seasonIdx ?? ST.seasonIdx;
  ST.seasonBlend = st.seasonBlend ?? ST.seasonBlend;
  ST.paused = !!st.paused;
  ST.speed = st.speed ?? ST.speed;
  ST.storms = st.storms ?? 0; ST.generation = st.generation ?? 0;
  ST.mutations = st.mutations ?? 0; ST.kills = st.kills ?? 0; ST.starved = st.starved ?? 0;
  ST.aged = st.aged ?? 0;                     // #10: compat — server vecchio senza aged -> 0
  ST.thirsty = st.thirsty ?? 0;               // #11: compat — server vecchio senza thirsty -> 0
  ST.fires = st.fires ?? 0;
  ST.rainMem = Math.min(1, Math.max(0, +st.rainMem || 0));     // memoria climatica (compat server vecchio -> 0)
  ST.droughtMem = Math.min(1, Math.max(0, +st.droughtMem || 0));
  // seed del mondo: se il server ne ha uno diverso dal nostro (reset/seed
  // remoti, o primo snapshot dopo che il server ha caricato un save), il
  // terreno va rigenerato — è funzione pura del seed e l'hook di terrain.js
  // ricostruisce scena (scene.js) e mini-mappa (ui.js).
  if (typeof st.seed === 'number' && st.seed !== getSeed()) {
    setSeed(st.seed >>> 0);
    initTerrain(getSeed());
  }
  ST.seed = st.seed ?? ST.seed;
  // #22: cella temporalesca x,z,r validata difensivamente; campi non validi
  // rimossi -> evento globale (compat server/snapshot vecchi senza x/z/r)
  if (st.storm) {
    const s = { ...st.storm, type: st.storm.type || 'storm' };   // compat: server vecchio senza type
    const cell = stormCellFields(s);
    if (cell) { s.x = cell.x; s.z = cell.z; s.r = cell.r; }
    else { delete s.x; delete s.z; delete s.r; }
    ST.storm = s;
  } else ST.storm = null;
  // meteo programmato (telegraph): compat — server vecchio senza wxNext -> null (nessun calendario)
  ST.wxNext = (st.wxNext && isFinite(st.wxNext.at)) ? { at: +st.wxNext.at, type: typeof st.wxNext.type === 'string' ? st.wxNext.type : 'storm', soon: !!st.wxNext.soon } : null;
  // compat: server vecchio senza fire -> null (nessun evento attivo)
  ST.fire = (st.fire && isFinite(st.fire.t) && isFinite(st.fire.x)) ? { ...st.fire } : null;
  ST.saved = !!st.saved;
  if (d.avg) ST.avg = d.avg;
  // cronaca effimera: il server è autorevole, l'anello viaggia solo quando cambia
  if (Array.isArray(d.chron)) chronReplace(d.chron);

  reconcileCells(d.prey || [], preyCells, maps.prey);
  reconcileCells(d.pred || [], predCells, maps.pred);
  reconcileCells(d.dec || [], decCells, maps.dec);
  reconcileCells(d.scav || [], scavCells, maps.scav);
  reconcileStatic(d.food || [], foodList, maps.food, makeFood);
  reconcileStatic(d.carc || [], carcasses, maps.carc, makeCarc);

  for (const ev of (d.fx || [])) fxQueue.push(ev);
  while (fxQueue.length > FX_CAP) fxQueue.shift();   // #28: cap difensivo anche lato snapshot
}

/* interpolazione delle posizioni (motion smooth a 60fps).
   Server: x/z convergono verso tx/tz (target dell'ultimo snapshot, 10Hz).
   Solo: la sim aggiorna x/z a scatti di 10Hz — x/z restano la VERITA della sim
   (AI e balance le leggono) e rx/rz sono le coordinate di RENDERING, ease con
   la STESSA formula esponenziale del server (stessa costante temporale): le
   view leggono rx/rz se esistono, altrimenti x. Snap difensivo oltre 100u
   (reset/load ricreano gli oggetti: nessun salto in-place legit — max ~60u di
   lag a 4x concelle a 80u/s, sotto soglia). */
export function interpolate(dt) {
  const a = 1 - Math.pow(0.0005, Math.min(dt, 0.1));
  for (const list of [preyCells, predCells, decCells, scavCells]) {
    for (const c of list) {
      if (solo) {
        if (c.rx === undefined) { c.rx = c.x; c.rz = c.z; continue; }
        c.rx += (c.x - c.rx) * a;
        c.rz += (c.z - c.rz) * a;
        const dx = c.x - c.rx, dz = c.z - c.rz;
        if (dx * dx + dz * dz > 10000) { c.rx = c.x; c.rz = c.z; }
      } else {
        c.x += (c.tx - c.x) * a;
        c.z += (c.tz - c.z) * a;
      }
    }
  }
}