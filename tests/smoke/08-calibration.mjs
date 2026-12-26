import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
const { SCENARIOS, scenarioById, defaultCalibration } = await imp('js/scenarios.js');
/* ---------- 8. Sfida: calibrationOverrides — taratura -> override CFG (issue #14) ----------
   La funzione è pura (nessuna mutazione di CFG/base): il chiamante browser
   (sfida.js) ripristina i default vergini e applica gli override con pathSet. */
console.log('scenarios.js calibrationOverrides');
const { calibrationOverrides } =
  await import(pathToFileURL(path.join(root, 'js/scenarios.js')).href);

ok('overrides: Prativa — food/capPrey diretti, fuoco ed epidemia azzerati, siccità ×0.5', () => {
  const s = scenarioById('prativa');
  const cal = defaultCalibration(s);
  const ov = calibrationOverrides(s, cal, cfg.CFG);
  const get = p => ov.find(o => o.path === p);
  assert.strictEqual(get('foodPerSec').value, cal.food, 'food -> foodPerSec');
  assert.strictEqual(get('caps.prey').value, cal.capPrey, 'capPrey -> caps.prey');
  assert.strictEqual(get('fire.chance').value, cfg.CFG.fire.chance * 0, 'fuoco ×0');
  assert.strictEqual(get('disease.chance').value, 0, 'epidemia ×0');
  for (let i = 0; i < 4; i++)
    assert.strictEqual(get(`weather.weights[${i}].drought`).value,
      cfg.CFG.weather.weights[i].drought * 0.5, `siccità ×0.5 [${i}]`);
  assert.ok(!get('respawnPreyRate'), 'prativa non ha immigrazione tarabile');
  assert.ok(!get('maxFood'), 'prativa non ha maxfood tarabile');
});
ok('overrides: Tempesta — immigrazione moltiplica tutti i rate, base letta da CFG', () => {
  const base = {
    respawnPreyRate: 2, respawnDecRate: 3, respawnScavRate: 4, respawnPredRate: 5,
    fire: { chance: 0.1 }, disease: { chance: 0.2 },
    weather: { weights: [{ drought: 1 }, { drought: 2 }, { drought: 3 }, { drought: 4 }] },
  };
  const s = scenarioById('tempesta');
  const cal = { ...defaultCalibration(s), immigrazione: 1.5 };
  const ov = calibrationOverrides(s, cal, base);
  const get = p => ov.find(o => o.path === p);
  const near = (p, want) => assert.ok(Math.abs(get(p).value - want) < 1e-9, `${p}: ${get(p).value} ≈ ${want}`);
  near('respawnPreyRate', 3);            // ×1.5
  near('respawnDecRate', 4.5);
  near('respawnScavRate', 6);
  near('respawnPredRate', 7.5);
  near('fire.chance', 0.15);             // ×1.5
  near('disease.chance', 0.24);          // ×1.2
  near('weather.weights[2].drought', 6); // ×2
  assert.strictEqual(get('maxFood').value, cal.maxfood, 'maxfood -> maxFood');
  assert.strictEqual(get('foodPerSec').value, cal.food, 'food -> foodPerSec');
});
ok('overrides: funzione pura — base e taratura non mutati', () => {
  const s = scenarioById('bosco');
  const cal = defaultCalibration(s);
  const base = JSON.parse(JSON.stringify(cfg.CFG));
  const before = JSON.stringify(cal);
  calibrationOverrides(s, cal, base);
  assert.strictEqual(JSON.stringify(cal), before, 'cal immutata');
  assert.deepStrictEqual(base, JSON.parse(JSON.stringify(cfg.CFG)), 'base immutata (è una copia)');
});
ok('overrides: capPrey non oltrepassa mai MAX_PREY (vincolo mesh views.js)', () => {
  for (const s of SCENARIOS)
    assert.ok(s.tarabili.capPrey.max <= cfg.MAX_PREY, s.id + ': capPrey.max');
});

