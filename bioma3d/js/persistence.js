// Persistenza su localStorage: save/load dello stato della simulazione.
// Questo modulo non importa three.js direttamente (solo le classi di entities).
import { ST, preyCells, predCells, decCells, foodList, carcasses, popHistory } from './state.js';
import { Cell, Food, Carcass, clearWorld } from './entities.js';
import { setSeed, getSeed } from './config.js';

const KEY = 'bioma3d.save.v1';

function hasStorage() { try { return typeof localStorage !== 'undefined' && localStorage; } catch { return null; } }

export function hasSaved() {
  const ls = hasStorage();
  try { return !!(ls && ls.getItem(KEY)); } catch { return false; }
}

export function saveState() {
  const ls = hasStorage();
  if (!ls) return;
  try {
    const data = {
      seed: getSeed(),
      st: {
        simT: ST.simT, seasonIdx: ST.seasonIdx, seasonBlend: ST.seasonBlend,
        storms: ST.storms, generation: ST.generation, mutations: ST.mutations,
        kills: ST.kills, starved: ST.starved, speed: ST.speed,
        storm: ST.storm ? { t: ST.storm.t, dur: ST.storm.dur, wind: ST.storm.wind } : null,
      },
      prey: preyCells.map(c => ({ k: c.kind, x: c.x, z: c.z, e: c.energy, h: c.heading, t: c.t })),
      pred: predCells.map(c => ({ k: c.kind, x: c.x, z: c.z, e: c.energy, h: c.heading, t: c.t })),
      dec: decCells.map(c => ({ k: c.kind, x: c.x, z: c.z, e: c.energy, h: c.heading, t: c.t })),
      food: foodList.map(f => ({ x: f.x, z: f.z })),
      carc: carcasses.map(k => ({ x: k.x, z: k.z, life: k.life, hue: k.hue })),
      popHistory: popHistory.slice(),
    };
    ls.setItem(KEY, JSON.stringify(data));
  } catch { /* quota o storage non disponibile: ignora */ }
}

/* Ricostruisce il mondo dal salvataggio. Ritorna false se assente/corrotto, senza lanciare. */
export function loadState() {
  const ls = hasStorage();
  if (!ls) return false;
  let d;
  try {
    const raw = ls.getItem(KEY);
    if (!raw) return false;
    d = JSON.parse(raw);
    if (!d || !Array.isArray(d.prey) || !Array.isArray(d.food) || typeof d.st !== 'object') return false;
  } catch { return false; }
  try {
    clearWorld();                       // rimuove mesh e azzera gli array
    if (d.seed) { setSeed(d.seed); ST.seed = getSeed(); }
    const st = d.st;
    ST.simT = +st.simT || ST.simT;
    ST.seasonIdx = st.seasonIdx | 0; ST.seasonBlend = +st.seasonBlend || 1;
    ST.storms = st.storms | 0; ST.generation = st.generation | 0;
    ST.mutations = st.mutations | 0; ST.kills = st.kills | 0; ST.starved = st.starved | 0;
    ST.speed = +st.speed || 1;
    ST.storm = st.storm && isFinite(st.storm.t) ? { t: +st.storm.t, dur: +st.storm.dur || 20, wind: +st.storm.wind || 0 } : null;
    const restore = (src, arr) => {
      for (const c of src) {
        if (!c || !isFinite(c.x) || !isFinite(c.z)) continue;
        const cell = new Cell(c.x, c.z, c.k, c.t);
        cell.energy = isFinite(c.e) ? c.e : cell.energy;
        if (isFinite(c.h)) cell.heading = c.h;
        arr.push(cell);
      }
    };
    restore(d.prey, preyCells);
    restore(d.pred, predCells);
    restore(d.dec, decCells);
    for (const f of d.food) if (f && isFinite(f.x) && isFinite(f.z)) foodList.push(new Food(f.x, f.z));
    for (const k of d.carc) if (k && isFinite(k.x) && isFinite(k.z)) {
      const c = new Carcass(k.x, k.z, isFinite(k.hue) ? k.hue : 40);
      c.life = +k.life || 0;
      carcasses.push(c);
    }
    popHistory.push(...(Array.isArray(d.popHistory) ? d.popHistory : []));
    return true;
  } catch { return false; }
}
