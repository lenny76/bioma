import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- handling time (issue #9): il predatore elabora il pasto ---------- */
console.log('handling time (issue #9)');

ok('#9: l\'uccisione apre la finestra di elaborazione; la preda successiva è immune', () => {
  clearWorld();
  const pred = new Cell(0, 0, 'pred');
  predCells.push(pred);
  const preyAt = () => {
    const p = new Cell(0, 0, 'prey');
    p.t = { ...p.t, speed: 0, size: 1 };          // ferma e compatta (entro r+3)
    preyCells.push(p);
    gridPrey.rebuild(preyCells);
    return p;
  };
  const p1 = preyAt();
  pred.tick(1 / 30);
  assert.ok(p1.dead, 'prima uccisione: la preda muore');
  assert.ok(pred.handle > cfg.CFG.predHandling - 0.1 && pred.handle <= cfg.CFG.predHandling,
    'dopo l\'uccisione handle = predHandling (un tick gia\' decrementato)');
  const p2 = preyAt();                             // stessa posizione: entro r+3
  pred.handle = cfg.CFG.predHandling;              // finestra piena
  pred.tick(1 / 30);
  assert.ok(!p2.dead, 'in elaborazione: nessuna seconda uccisione');
  pred.handle = 0;                                 // finestra scaduta
  pred.tick(1 / 30);
  assert.ok(p2.dead, 'fuori elaborazione: si caccia di nuovo');
  // cleanup: la seconda uccisione potrebbe aver fatto dividere il predatore
  // (energy >= predSplitEnergy) — distruggiamo TUTTE le celle dei listini
  for (const c of predCells) c.destroy();
  for (const c of preyCells) c.destroy();
  predCells.length = 0; preyCells.length = 0;
});

ok('#9: handle decrementa per tick (come il cooldown di divisione)', () => {
  clearWorld();
  const pred = new Cell(0, 0, 'pred');
  predCells.push(pred);
  pred.handle = 2;
  pred.tick(0.5);
  assert.ok(Math.abs(pred.handle - 1.5) < 1e-9, 'handle -= dt');
  pred.destroy(); predCells.length = 0;
});

ok('#9: il predatore in elaborazione vagola (non congela)', () => {
  clearWorld();
  const s = spawnOnLand();                         // terra ferma e non ripida
  const pred = new Cell(s.x, s.z, 'pred');
  predCells.push(pred);
  pred.handle = 3;
  const x0 = pred.x, z0 = pred.z;
  for (let i = 0; i < 5; i++) pred.move(1 / 30);
  assert.ok(Math.hypot(pred.x - x0, pred.z - z0) > 0.5, 'il predatore in elaborazione si muove');
  pred.destroy(); predCells.length = 0;
});

ok('#9: handle è transiente — non serializzato, azzerato al load', () => {
  clearWorld();
  const pred = new Cell(0, 0, 'pred');
  predCells.push(pred);
  pred.handle = 5;
  saveHandling();
  const raw = JSON.parse(globalThis.localStorage.getItem('bioma3d.save.v1'));
  assert.ok(raw.pred.length >= 1, 'predatore nel save');
  assert.ok(!('handle' in raw.pred[0]), 'handle non deve essere serializzato');
  assert.strictEqual(loadHandling(), true);
  const restored = predCells.find(c => c.kind === 'pred');
  assert.ok(restored && restored.handle === 0, 'al load handle riparte da 0');
});

