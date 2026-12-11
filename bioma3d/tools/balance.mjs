// Misura di bilanciamento: sim 840s (12 stagioni) e campionamento popolazioni.
// Uso (dalla root bioma3d):  node tools/balance.mjs [seed]
// Riferimento baseline pre-fix (audit): pred fissa a MAX_PRED=18, prede 0-40 con crolli a 0-7.
// L'applySeasons reale vive in scene.js (no-op nello stub dei test): qui avanzo seasonIdx a mano.
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(new URL('.', import.meta.url)));

const mem = new Map();
globalThis.localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
  clear: () => mem.clear(),
};
registerHooks(await import(pathToFileURL(path.join(root, 'tests/hooks.mjs')).href));

const cfg = await import(pathToFileURL(path.join(root, 'js/config.js')).href);
const { sim, resetSim } = await import(pathToFileURL(path.join(root, 'js/sim.js')).href);
const { ST, preyCells, predCells, decCells } = await import(pathToFileURL(path.join(root, 'js/state.js')).href);

const SEED = Number(process.argv[2] || 1);
const TOTAL = 840;
cfg.setSeed(SEED);
resetSim();
const dt = 1 / 30;
const samples = [];
let next = 60;
for (let t = 0; t < TOTAL; t += dt) {
  ST.seasonIdx = Math.floor(ST.simT / cfg.SEASON_LEN) % 4;
  sim(dt);
  if (ST.simT >= next) {
    samples.push({ t: Math.round(ST.simT), prey: preyCells.length, pred: predCells.length, dec: decCells.length });
    next += 60;
  }
}
const preyArr = samples.map(s => s.prey), predArr = samples.map(s => s.pred);
const med = a => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
console.log(`seed ${SEED}: pred min/med/max = ${Math.min(...predArr)}/${med(predArr)}/${Math.max(...predArr)} (cap ${cfg.MAX_PRED})`);
console.log(`          prey min/med/max = ${Math.min(...preyArr)}/${med(preyArr)}/${Math.max(...preyArr)} (cap ${cfg.MAX_PREY})`);
console.log(`          prey<10: ${preyArr.filter(v => v < 10).length}/${samples.length} campioni · pred a cap: ${predArr.filter(v => v >= cfg.MAX_PRED).length}/${samples.length}`);
console.log('          serie:', samples.map(s => `${s.t}s p${s.prey}/r${s.pred}`).join(' '));