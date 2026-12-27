// Formato di salvataggio condiviso tra server (disco/snapshot) e client
// (localStorage): un solo posto per la lista dei campi serializzati e per la
// validazione difensiva in lettura. Modulo headless (nessun three.js).
// Prima la lista dei campi era duplicata in server/index.js e persistence.js:
// dimenticare un campo in uno dei due creava drift tra i due salvataggi.
import { clamp, getSeed, getRngState } from './config.js';
import { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses, popHistory } from './state.js';
import { Cell } from './entities.js';

export const SAVE_VERSION = 8;
export const KINDS = ['prey', 'pred', 'dec', 'scav'];

/* ---------- encoding (stato -> JSON) ---------- */
export function serializeCell(c, withId = true) {
  const r = {
    k: c.kind, x: c.x, z: c.z, e: c.energy, i: c.inf,
    h: c.heading, a: c.age, th: c.thirst, st: Number.isFinite(c.stam) ? c.stam : 1, t: c.t,
  };
  return withId ? { id: c.id, ...r } : r;
}
export function serializeFood(f, withId = true) {
  return withId ? { id: f.id, x: f.x, z: f.z } : { x: f.x, z: f.z };
}
export function serializeCarcass(k, withId = true) {
  const r = { x: k.x, z: k.z, life: k.life, hue: k.hue };
  return withId ? { id: k.id, ...r } : r;
}
/* #22: campi opzionali della cella temporalesca (x,z,r). Ritorna l'oggetto solo
   se tutti finiti e raggio > 0; altrimenti null -> evento globale (siccità,
   ondata, save vecchi). Unica validazione condivisa tra save/load server e client. */
export function stormCellFields(s) {
  if (!s || typeof s !== 'object') return null;
  if (!Number.isFinite(s.x) || !Number.isFinite(s.z) || !Number.isFinite(s.r) || s.r <= 0) return null;
  return { x: +s.x, z: +s.z, r: +s.r };
}
export function serializeSt(STATE) {
  return {
    simT: STATE.simT, seasonIdx: STATE.seasonIdx, seasonBlend: STATE.seasonBlend,
    storms: STATE.storms, fires: STATE.fires, generation: STATE.generation, mutations: STATE.mutations,
    kills: STATE.kills, starved: STATE.starved, aged: STATE.aged, thirsty: STATE.thirsty, speed: STATE.speed,
    storm: STATE.storm ? {
      type: STATE.storm.type, t: STATE.storm.t, dur: STATE.storm.dur, wind: STATE.storm.wind,
      ...(stormCellFields(STATE.storm) || {}),
    } : null,
    wxNext: STATE.wxNext ? { at: STATE.wxNext.at, type: STATE.wxNext.type, soon: !!STATE.wxNext.soon } : null,
    rainMem: STATE.rainMem || 0, droughtMem: STATE.droughtMem || 0,   // memoria climatica
  };
}
/* Corpo completo del save. Server: withIds=true, popHistory esclusa (lo stato
   del grafico è solo client). Client: withIds=false, popHistory inclusa. */
export function encodeSave({ withIds = false, withPopHistory = false } = {}) {
  const d = {
    v: SAVE_VERSION,
    seed: getSeed(),
    rngState: getRngState(),
    st: serializeSt(ST),
    prey: preyCells.map(c => serializeCell(c, withIds)),
    pred: predCells.map(c => serializeCell(c, withIds)),
    dec: decCells.map(c => serializeCell(c, withIds)),
    scav: scavCells.map(c => serializeCell(c, withIds)),
    food: foodList.map(f => serializeFood(f, withIds)),
    carc: carcasses.map(k => serializeCarcass(k, withIds)),
  };
  if (withPopHistory) d.popHistory = popHistory.slice();
  return d;
}

/* ---------- validazione in lettura (save corrotti) ---------- */
export const num = (v, def) => (typeof v === 'number' && isFinite(v)) ? v : def;
export const arr = a => Array.isArray(a) ? a : [];
export function okCellRecord(c) {
  return !!c && typeof c === 'object' && isFinite(c.x) && isFinite(c.z) && KINDS.includes(c.k);
}
export function okPointRecord(p) {
  return !!p && isFinite(p.x) && isFinite(p.z);
}
/* Ricostruisce una Cell dal record del save applicando i campi con default
   difensivi (comportamento identico a prima in server e client): energia,
   infezione residua, heading, età, sete (clamp [0,1]). */
export function cellFromRecord(c, withId = false) {
  const cell = new Cell(c.x, c.z, c.k, (c.t && typeof c.t === 'object') ? c.t : undefined);
  cell.energy = isFinite(c.e) ? c.e : cell.energy;
  if (isFinite(c.i)) cell.inf = c.i;
  if (isFinite(c.h)) cell.heading = c.h;
  if (isFinite(c.a)) cell.age = c.a;
  if (isFinite(c.th)) cell.thirst = clamp(c.th, 0, 1);
  if (isFinite(c.st)) cell.stam = clamp(c.st, 0, 1);   // stamina: default 1 per save vecchi
  if (withId && c.id) cell.id = c.id;
  return cell;
}
