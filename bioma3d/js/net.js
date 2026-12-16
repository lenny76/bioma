// Client di rete: si connette al server di simulazione, riconcilia gli snapshot nel
// mondo locale (entity con id stabili -> le view non vengono ricreate) e invia comandi.
// Il client NON simula: le posizioni arrivano dal server e vengono interpolate localmente.
import { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses } from './state.js';
import { fxQueue } from './fx.js';
import { heightAt } from './terrain.js';

export let connected = false;
let ws = null;

const maps = { prey: new Map(), pred: new Map(), dec: new Map(), scav: new Map(), food: new Map(), carc: new Map() };

export function wsUrl() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws`;
}

export function connect() {
  if (ws) return;
  ws = new WebSocket(wsUrl());
  ws.onopen = () => { connected = true; };
  ws.onclose = () => {
    connected = false; ws = null;
    // il server può riavviare: riprova da solo (backoff fisso, snapshot già riconciliabili)
    setTimeout(connect, 2000);
  };
  ws.onerror = () => { connected = false; };
  ws.onmessage = e => {
    let d; try { d = JSON.parse(e.data); } catch { return; }
    applySnapshot(d);
  };
}

export function send(cmd) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(cmd));
}

/* ---------- proxy entità (campi letti dalla view) ---------- */
function makeCell(s) {
  const isPred = s.k === 'pred', isDec = s.k === 'dec', isScav = s.k === 'scav';
  const t = s.t || {};
  const p = { id: s.id, kind: s.k, isPred, isDec, isScav, x: s.x, z: s.z, tx: s.x, tz: s.z,
    energy: s.e, inf: s.i || 0, heading: s.h, t, dead: false };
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
    else { p.tx = s.x; p.tz = s.z; p.energy = s.e; p.inf = s.i || 0; p.heading = s.h; }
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
  ST.fires = st.fires ?? 0;
  ST.seed = st.seed ?? ST.seed;
  ST.storm = st.storm ? { ...st.storm, type: st.storm.type || 'storm' } : null;   // compat: server vecchio senza type
  // compat: server vecchio senza fire -> null (nessun evento attivo)
  ST.fire = (st.fire && isFinite(st.fire.t) && isFinite(st.fire.x)) ? { ...st.fire } : null;
  ST.saved = !!st.saved;
  if (d.avg) ST.avg = d.avg;

  reconcileCells(d.prey || [], preyCells, maps.prey);
  reconcileCells(d.pred || [], predCells, maps.pred);
  reconcileCells(d.dec || [], decCells, maps.dec);
  reconcileCells(d.scav || [], scavCells, maps.scav);
  reconcileStatic(d.food || [], foodList, maps.food, makeFood);
  reconcileStatic(d.carc || [], carcasses, maps.carc, makeCarc);

  for (const ev of (d.fx || [])) fxQueue.push(ev);
}

/* interpolazione delle posizioni verso il target del server (motion smooth a 60fps) */
export function interpolate(dt) {
  const a = 1 - Math.pow(0.0005, Math.min(dt, 0.1));
  for (const list of [preyCells, predCells, decCells, scavCells]) {
    for (const c of list) {
      c.x += (c.tx - c.x) * a;
      c.z += (c.tz - c.z) * a;
    }
  }
}