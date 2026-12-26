import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- 3. modello puro (nessun three/scene) ---------- */
console.log('modello puro');

ok('Cell non importa three/scene ed e\' modello puro', () => {
  const c = new Cell(0, 0, 'prey');
  assert.ok(!('mesh' in c) && !('group' in c) && !('nucleus' in c), 'Cell non deve avere meshes');
  assert.ok(!('group' in c), 'Cell non deve avere gruppi 3D');
  c.destroy();
});
ok('Food/Carcass: dati puri', () => {
  const f = new Food(5, 5);
  assert.strictEqual(f.x, 5); assert.strictEqual(f.eaten, false);
  assert.ok(!('mesh' in f), 'Food non deve avere mesh');
  f.destroy();
  const k = new Carcass(5, 5, 120);
  assert.strictEqual(k.hue, 120);
  assert.ok(!('mesh' in k), 'Carcass non deve avere mesh');
  k.destroy();
});
ok('pushFx: gli eventi flash entrano in fxQueue', () => {
  resetSim();
  fxQueue.length = 0;
  const c = new Cell(0, 0, 'pred');
  // force attack: altra preda vicina dentro r+3
  const p = new Cell(0.5, 0.5, 'prey');
  p.x = c.x; p.z = c.z;
  p.t = { ...p.t, speed: 0, size: 1 };  // fermo per compattezza
  gridPrey.rebuild([p]);               // metti la preda nella griglia
  c.tick(1 / 30);
  assert.ok(fxQueue.length >= 1, 'flash atteso in fxQueue');
  assert.strictEqual(fxQueue[0].type, 'flash');
  p.destroy(); c.destroy();
});

