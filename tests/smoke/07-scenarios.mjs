import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
const { HARMONY_SPECIES } = await imp('js/harmony.js');
/* ---------- 7. Sfida: js/scenarios.js (issue #13) ---------- */
console.log('scenarios.js (scenario + modello di stato)');
const { SCENARIOS, scenarioById, defaultCalibration, clampCalibration,
  createGame, setCalibration, startRun, pushSample, endRun, resetGame } =
  await import(pathToFileURL(path.join(root, 'js/scenarios.js')).href);

ok('scenarios: >= 3 definitivi, id univoci, specie sottosetto canonico in ordine', () => {
  assert.ok(SCENARIOS.length >= 3, 'almeno 3 scenario');
  const ids = new Set(SCENARIOS.map(s => s.id));
  assert.strictEqual(ids.size, SCENARIOS.length, 'id univoci');
  for (const s of SCENARIOS) {
    assert.ok(s.seed >= 1 && Number.isFinite(s.seed), s.id + ': seed');
    assert.ok(s.durata > 0 && s.stagioni > 0, s.id + ': durate');
    let prev = -1;
    for (const sp of s.specie) {
      const i = HARMONY_SPECIES.indexOf(sp);
      assert.ok(i > prev, s.id + ': specie in ordine canonico (' + sp + ')');
      prev = i;
    }
  }
});
ok('scenarios: modificatori — pesi finiti e >= 0', () => {
  for (const s of SCENARIOS)
    for (const [k, w] of Object.entries(s.modificatori))
      assert.ok(Number.isFinite(w) && w >= 0, `${s.id}.${k} = ${w}`);
});
ok('scenarios: tarabili coerenti (min <= def <= max, step > 0)', () => {
  for (const s of SCENARIOS)
    for (const [k, t] of Object.entries(s.tarabili)) {
      assert.ok(Number.isFinite(t.min) && Number.isFinite(t.max) && Number.isFinite(t.def), `${s.id}.${k}: range`);
      assert.ok(t.min <= t.def && t.def <= t.max, `${s.id}.${k}: def fuori range`);
      assert.ok(t.step > 0, `${s.id}.${k}: step`);
    }
});
ok('scenarios: difficoltà progressiva (specie, urti, durata)', () => {
  const [a, b, c] = SCENARIOS;
  assert.ok(a.specie.length < b.specie.length && b.specie.length < c.specie.length, 'specie 2<3<4');
  const w = s => Object.values(s.modificatori).reduce((x, y) => x + y, 0);
  assert.ok(w(a) < w(b) && w(b) < w(c), `urti ${w(a)}<${w(b)}<${w(c)}`);
  assert.ok(a.durata < b.durata && b.durata < c.durata, 'durate crescenti');
});
ok('scenarios: scenarioById + defaultCalibration', () => {
  assert.strictEqual(scenarioById('prativa').id, 'prativa');
  assert.strictEqual(scenarioById('nope'), null);
  const cal = defaultCalibration(SCENARIOS[0]);
  for (const [k, t] of Object.entries(SCENARIOS[0].tarabili))
    assert.strictEqual(cal[k], t.def, k);
});
ok('scenarios: clampCalibration limita ai range + fallback difensivo', () => {
  const s = SCENARIOS[2];
  const cal = clampCalibration(s, { prey0: 99999, food: -5, immigrazione: NaN, capPrey: 100 });
  assert.strictEqual(cal.prey0, s.tarabili.prey0.max, 'clamp al max');
  assert.strictEqual(cal.food, s.tarabili.food.min, 'clamp al min');
  assert.strictEqual(cal.immigrazione, s.tarabili.immigrazione.def, 'NaN -> def');
  assert.strictEqual(cal.capPrey, s.tarabili.capPrey.min, 'clamp al min');
});
ok('scenarios: createGame valida l\'id', () => {
  assert.throws(() => createGame('nope'));
  const g = createGame('prativa');
  assert.strictEqual(g.phase, 'setup');
  assert.strictEqual(g.samples.length, 0);
  assert.strictEqual(g.score, null);
});
ok('scenarios: transizioni setup -> running -> ended + punteggio', () => {
  const g = createGame('prativa');
  assert.throws(() => endRun(g), 'endRun fuori da running');
  startRun(g);
  assert.strictEqual(g.phase, 'running');
  assert.throws(() => startRun(g), 'doppio start');
  for (let i = 0; i < 60; i++)
    pushSample(g, { t: i, prey: 800 + (i % 7) * 5, pred: 16 + (i % 3), dec: 40, scav: 20, starved: 0, thirsty: 0 });
  endRun(g);
  assert.strictEqual(g.phase, 'ended');
  assert.strictEqual(g.score.vivo, true);
  assert.ok(g.score.harmony.totale > 90, 'storico sano: ' + g.score.harmony.totale);
});
ok('scenarios: Prativa valuta solo le specie attive (dec/scav=0 non falliscono)', () => {
  const g = createGame('prativa');
  startRun(g);
  for (let i = 0; i < 60; i++) pushSample(g, { t: i, prey: 500, pred: 16, dec: 0, scav: 0 });
  endRun(g);
  assert.strictEqual(g.score.vivo, true, 'prativa non esige decompositori/necrofagi');
});
ok('scenarios: resetGame mantiene seed+taratura, azzera storico/score', () => {
  const g = createGame('bosco');
  setCalibration(g, { food: 45 });
  startRun(g);
  pushSample(g, { t: 0, prey: 100, pred: 10 });
  endRun(g);
  resetGame(g);
  assert.strictEqual(g.phase, 'setup');
  assert.strictEqual(g.samples.length, 0);
  assert.strictEqual(g.score, null);
  assert.strictEqual(g.calibration.food, 45, 'retry: stessa taratura');
  assert.strictEqual(g.scenario.seed, 42, 'retry: stesso seed');
});
ok('scenarios: pushSample fuori da running ignorato in silenzio', () => {
  const g = createGame('prativa');
  pushSample(g, { t: 0, prey: 1 });
  assert.strictEqual(g.samples.length, 0);
});

