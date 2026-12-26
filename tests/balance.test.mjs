// Controllo di regressione del bilanciamento ecosistema (gate tracciato, in CI).
// Uso (dalla root del progetto):  node tests/balance.test.mjs [seed ...]
// Default: 1 7 42. Set di robustezza: 1 5 7 42 99 256.
// Exit 0 se tutte le regole passano, altrimenti 1.
//
// Regole (misurate sugli seed di riferimento del 2026-12-13):
//   - prede: mai sotto 10 in alcun campione (0 campioni sotto soglia)
//   - predatori: sempre >= 1 in ogni campione (ecosistema vivo)
//   - necrofagi: sempre >= 1 in ogni campione (specie non estinta)
//   - prede: max >= 40 (popolazione sana, non crollo)
// Il "predatori al cap" e' una limitazione nota e accettata (TODO #1,
// nota finale): viene riportato come info, non blocca il gate.
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(new URL('.', import.meta.url)));

// finto localStorage PRIMA di importare config.js (legge il seed all'avvio)
const mem = new Map();
globalThis.localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
  clear: () => mem.clear(),
};

const cfg = await import(pathToFileURL(path.join(root, 'js/config.js')).href);
const { initTerrain } = await import(pathToFileURL(path.join(root, 'js/terrain.js')).href);
const { sim, resetSim } = await import(pathToFileURL(path.join(root, 'js/sim.js')).href);
const { ST, preyCells, predCells, scavCells } = await import(pathToFileURL(path.join(root, 'js/state.js')).href);

const SEEDS = process.argv.slice(2)
  .map(s => Number(s))
  .filter(n => Number.isFinite(n) && n >= 1);
if (!SEEDS.length) SEEDS.push(1, 7, 42);

const TOTAL = 840;          // 12 stagioni
const dt = 1 / 30;
let failures = 0;

for (const SEED of SEEDS) {
  cfg.setSeed(SEED);
  initTerrain(SEED);   // mondo procedurale del seed (terreno/fiumi/biomi — fase 1)
  resetSim();
  const samples = [];
  let next = 60;
  for (let t = 0; t < TOTAL; t += dt) {
    sim(dt);
    if (ST.simT >= next) {
      const sick = preyCells.reduce((n, c) => n + (c.inf > 0 ? 1 : 0), 0)
                 + predCells.reduce((n, c) => n + (c.inf > 0 ? 1 : 0), 0);
      samples.push({ t: Math.round(ST.simT), prey: preyCells.length, pred: predCells.length, scav: scavCells.length, sick });
      next += 60;
    }
  }
  const preyArr = samples.map(s => s.prey);
  const predArr = samples.map(s => s.pred);
  const minPrey = Math.min(...preyArr), maxPrey = Math.max(...preyArr);
  const minPred = Math.min(...predArr);
  const minScav = Math.min(...samples.map(s => s.scav));
  const atCap = predArr.filter(v => v >= cfg.MAX_PRED).length;
  const below10 = preyArr.filter(v => v < 10).length;
  const maxSick = Math.max(...samples.map(s => s.sick));
  const problems = [];
  if (below10 > 0) problems.push(`prede<10 in ${below10}/${samples.length} campioni`);
  if (minPred < 1) problems.push(`predatori=0 in ${predArr.filter(v => v < 1).length}/${samples.length} campioni`);
  if (minScav < 1) problems.push(`necrofagi=0 in ${samples.filter(s => s.scav < 1).length}/${samples.length} campioni`);
  if (maxPrey < 40) problems.push(`popolazione max troppo bassa: ${maxPrey}`);
  const ok = problems.length === 0;
  console.log(`seed ${SEED}: ${ok ? 'OK  ' : 'FAIL'} — prede min/max ${minPrey}/${maxPrey} · predatori min ${minPred} · necrofagi min ${minScav} · malati max ${maxSick} (info) · a cap ${atCap}/${samples.length} (info) · prede<10: ${below10}`);
  if (!ok) { failures += problems.length; for (const p of problems) console.error(`  - ${p}`); }
}
if (failures) { console.error(`\n${failures} regola/e fallita/e`); process.exit(1); }
console.log('\nbilanciamento OK');
