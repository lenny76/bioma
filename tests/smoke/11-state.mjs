import { ok } from './harness.mjs';
import { assert, cfg } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses, resetSim, sim } = model;
/* ---------- 11. stato globale: resetSim e isolamento tra mondi ---------- */
console.log('state.js / sim.js - reset e determinismo');

ok('resetSim azzera mondo e contatori (stato pulito)', () => {
  cfg.setSeed(321);
  resetSim();
  // sporca lo stato: valvola, contatori, eventi e tick di simulazione
  ST.immigrazione = 2.5;
  ST.storms = 7; ST.fires = 3; ST.kills = 99;
  for (let i = 0; i < 20; i++) sim(1 / 30);
  assert.ok(preyCells.length > 0);
  cfg.setSeed(321);
  resetSim();
  assert.strictEqual(ST.immigrazione, 1);
  assert.strictEqual(ST.storm, null);
  assert.strictEqual(ST.fire, null);
  assert.strictEqual(ST.storms, 0);
  assert.strictEqual(ST.fires, 0);
  assert.strictEqual(ST.kills, 0);
  assert.strictEqual(predCells.length, 30);
  assert.strictEqual(decCells.length, 40);
  assert.strictEqual(scavCells.length, 25);
  assert.strictEqual(foodList.length, 1000);
  assert.strictEqual(carcasses.length, 0);
});

ok('stesso seed dopo resetSim = stesso flusso (nessuna contaminazione)', () => {
  const run = seed => {
    cfg.setSeed(seed);
    resetSim();
    for (let i = 0; i < 30; i++) sim(1 / 30);
    return { prey: preyCells.length, pred: predCells.length, food: foodList.length,
      rng: cfg.getRngState(), px: preyCells[0].x, pz: preyCells[0].z };
  };
  const a = run(555);
  run(999);                 // mondo diverso in mezzo, per sporcare gli stati di modulo
  const b = run(555);
  assert.deepStrictEqual(b, a);
  resetSim();
});
