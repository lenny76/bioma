import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- 3c. inspect.js — modalità griglia d'ispezione (issue #5, opzionale) ---------- */
console.log('inspect.js (griglia ispezione)');
const { GRID_CELL, GRID_N, GRID_MODES, GRID_LABELS, GRID_QUOTA_COLORS,
  gridColorQuota, gridColorMoisture, gridColorFood, gridColor } =
  await import(pathToFileURL(path.join(root, 'js/inspect.js')).href);

ok('griglia: copre il mondo + modalità/etichette complete', () => {
  assert.strictEqual(GRID_N * GRID_CELL, cfg.WORLD * 2, 'la griglia deve coprire [-WORLD, +WORLD]');
  assert.deepStrictEqual(GRID_MODES, ['umidita', 'quota', 'cibo']);
  for (const m of GRID_MODES) assert.ok(GRID_LABELS[m], 'etichetta mancante per ' + m);
});

ok('gridColorQuota: una classe = un colore (soglie heightClass)', () => {
  assert.strictEqual(gridColorQuota(cfg.WATER_Y - 0.1), GRID_QUOTA_COLORS.sommersa);
  assert.strictEqual(gridColorQuota(-1.0), GRID_QUOTA_COLORS.spiaggia);
  assert.strictEqual(gridColorQuota(0.5), GRID_QUOTA_COLORS.piana);
  assert.strictEqual(gridColorQuota(5), GRID_QUOTA_COLORS.collina);
  assert.strictEqual(gridColorQuota(8), GRID_QUOTA_COLORS.monte);
  const uniq = new Set(Object.values(GRID_QUOTA_COLORS));
  assert.strictEqual(uniq.size, 5, 'le 5 classi devono avere colori distinti');
});

ok('gridColorMoisture: stop arido/sub-umido/umido + clamp fuori range', () => {
  assert.strictEqual(gridColorMoisture(0), 0xc98f3d, 'm=0 -> arido');
  assert.strictEqual(gridColorMoisture(0.5), 0x4a9c46, 'm=0.5 -> sub-umido');
  assert.strictEqual(gridColorMoisture(1), 0x2a6ad0, 'm=1 -> umido');
  assert.strictEqual(gridColorMoisture(-1), 0xc98f3d, 'clamp inferiore');
  assert.strictEqual(gridColorMoisture(2), 0x2a6ad0, 'clamp superiore');
  const mid = gridColorMoisture(0.25);            // interpolato: né stop 0 né stop 1
  assert.notStrictEqual(mid, 0xc98f3d);
  assert.notStrictEqual(mid, 0x2a6ad0);
});

ok('gridColorFood: soglie 0/<3/<8/≥8 con colori distinti', () => {
  const c0 = gridColorFood(0), c1 = gridColorFood(2), c5 = gridColorFood(7), c9 = gridColorFood(9);
  assert.strictEqual(new Set([c0, c1, c5, c9]).size, 4, 'i 4 livelli devono distinguersi');
  assert.strictEqual(gridColorFood(3), c5, 'n=3 è moderato (soglia <8)');
});

ok('gridColor: dispatch per modalità + deterministico', () => {
  assert.strictEqual(gridColor('quota', 5, 0.5, 3), gridColorQuota(5));
  assert.strictEqual(gridColor('cibo', 5, 0.5, 9), gridColorFood(9));
  assert.strictEqual(gridColor('umidita', 5, 0.5, 9), gridColorMoisture(0.5));
  assert.strictEqual(gridColor('quota', 0.5, 0.9, 0), gridColor('quota', 0.5, 0.1, 99),
    'il dispatch non deve dipendere da input non usati dalla modalità');
});

