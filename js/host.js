// Motore di simulazione condiviso tra server (Node) e client (modalità solo).
// Modulo puro: nessun import Node, quindi il client può importarlo. Il server
// delega qui tick e comandi; la modalità solo usa gli stessi percorsi in-browser.
import { setSeed, getSeed } from './config.js';
import { ST, preyCells, predCells, decCells, scavCells, foodList } from './state.js';
import { spawnOnLand, Cell, Food } from './entities.js';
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
      for (let i = 0; i < 40; i++) { const p = spawnOnLand(); foodList.push(new Food(p.x, p.z)); }
      break;
    case 'pred': { const p = spawnOnLand(); predCells.push(new Cell(p.x, p.z, 'pred')); } break;
    case 'scav': { const p = spawnOnLand(); scavCells.push(new Cell(p.x, p.z, 'scav')); } break;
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
    case 'seed': { const v = m.v >>> 0; if (v >= 1 && v <= 0xffffffff) { setSeed(v); initTerrain(getSeed()); resetSim(); } } break;
    case 'save': save(); break;
    case 'reload': load(); break;
  }
}