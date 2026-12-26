// Motore di simulazione condiviso tra server (Node) e client (modalità solo).
// Modulo puro: nessun import Node, quindi il client può importarlo. Il server
// delega qui tick e comandi; la modalità solo usa gli stessi percorsi in-browser.
import { setSeed, getSeed, clamp, rng, CFG } from './config.js';
import { ST, preyCells, predCells, decCells, scavCells, foodList } from './state.js';
import { spawnOnLand, spawnNearCell, Cell, Food } from './entities.js';
import { sim, resetSim, startStorm, startFire, startOutbreak } from './sim.js';
import { initTerrain } from './terrain.js';

const SUB_DT = 0.05;   // passo max per sub-tick (physics stabile)

/* Esegue `seconds` secondi di simulazione in sub-tick (come il loop del server). */
export function runSimTicks(seconds) {
  let rem = seconds;
  while (rem > 0) { const step = Math.min(SUB_DT, rem); sim(step); rem -= step; }
}

/* Comandi dal client. `ctx` inietta la persistenza: il server usa il disco
   ({save: saveDisk, load: loadDisk}), la modalità solo il localStorage. */
export function applyCommand(m, ctx) {
  if (!m || typeof m !== 'object') return;
  const save = ctx && typeof ctx.save === 'function' ? ctx.save : () => {};
  const load = ctx && typeof ctx.load === 'function' ? ctx.load : () => {};
  switch (m.cmd) {
    case 'pause': ST.paused = !!m.v; break;
    case 'speed': if (typeof m.v === 'number' && m.v > 0) ST.speed = m.v; break;
    case 'storm': startStorm(typeof m.type === 'string' ? m.type : undefined); break;
    case 'fire': startFire(); break;
    case 'disease': startOutbreak(); break;
    case 'food':
      // come 'cibo': rispetto di CFG.maxFood (la riserva piena non accetta altro)
      for (let i = 0; i < 40 && foodList.length < CFG.maxFood; i++) { const p = spawnOnLand(); foodList.push(new Food(p.x, p.z)); }
      break;
    // valvola immigrazione (Sfida issue #15): moltiplicatore LIVE sui rate di
    // respawn — sim.js legge ST.immigrazione (0 = immigrazione spenta). Clamp
    // allo stesso range dei tarabili (0..3); valori non finiti ignorati.
    case 'immigrazione': {
      const v = Number(m.v);
      if (Number.isFinite(v)) ST.immigrazione = clamp(v, 0, 3);
    } break;
    // cibo d'emergenza (Sfida issue #15): cibo sganciato ACCANTO al branco —
    // intervento mirato, diverso dalla pioggia casuale 'food' qui sopra. Fino a
    // CFG.maxFood (la riserva piena non accetta altro); senza prede: terra a caso.
    case 'cibo': {
      const n = Number.isFinite(m.v) && m.v > 0 ? Math.min(300, Math.round(m.v)) : 50;
      for (let i = 0; i < n && foodList.length < CFG.maxFood; i++) {
        const src = preyCells.length ? preyCells[(rng() * preyCells.length) | 0] : null;
        const p = src ? spawnNearCell(src) : spawnOnLand();
        foodList.push(new Food(p.x, p.z));
      }
    } break;
    // cap effettivi per specie (CFG.caps.*): coerenti con la divisione — il
    // pulsante non deve poter superare il limite delle mesh né il cap di scenario
    case 'pred': { if (predCells.length >= CFG.caps.pred) break; const p = spawnOnLand(); predCells.push(new Cell(p.x, p.z, 'pred')); } break;
    case 'scav': { if (scavCells.length >= CFG.caps.scav) break; const p = spawnOnLand(); scavCells.push(new Cell(p.x, p.z, 'scav')); } break;
    // restart del mondo: seed richiesto (m.v, 1..0xffffffff) o casuale + save immediato.
    // initTerrain: il mondo procedurale (terreno/fiumi/biomi) segue il seed.
    case 'reset': {
      let v = (typeof m.v === 'number' && m.v >= 1 && m.v <= 0xffffffff) ? (m.v >>> 0) : 0;
      if (!v) v = ((Date.now() ^ (Math.random() * 0x100000000)) >>> 0) || 1;
      setSeed(v);
      initTerrain(getSeed());
      resetSim();
      save();
    } break;
    // seed: valida m.v PRIMA dello >>> 0 (come reset): altrimenti i negativi
    // fanno wrap (-5 -> 0xffffffff passerebbe il check di range). Non numerici ignorati.
    case 'seed': { const v = (typeof m.v === 'number' && m.v >= 1 && m.v <= 0xffffffff) ? (m.v >>> 0) : 0; if (v) { setSeed(v); initTerrain(getSeed()); resetSim(); } } break;
    case 'save': save(); break;
    case 'reload': load(); break;
  }
}