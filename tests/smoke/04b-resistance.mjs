import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- 4b. issue #6 — resistenza alle malattie (tratto ereditabile) ---------- */
console.log('resistenza (issue #6)');
ok('resistenza: default alla nascita in [resMin, resMax]', () => {
  const D = cfg.CFG.disease;
  for (let i = 0; i < 20; i++) {
    const c = new Cell(0, 0, 'prey');
    assert.ok(c.t.res >= D.resMin && c.t.res <= D.resMax, 'res alla nascita fuori range: ' + c.t.res);
    c.destroy();
  }
});
ok('resistenza: compat save — trait senza res -> 0, clamp difensivo', () => {
  const base = { speed: 1, size: 2, sense: 10, eff: 1, hue: 0 };
  const old = new Cell(0, 0, 'prey', { ...base });                    // save v3: niente res
  assert.strictEqual(old.t.res, 0, 'save vecchio senza res -> 0');
  const hi = new Cell(0, 0, 'prey', { ...base, res: 5 });
  assert.strictEqual(hi.t.res, cfg.CFG.clamp.res[1], 'res fuori range -> clamp alto');
  const lo = new Cell(0, 0, 'prey', { ...base, res: -2 });
  assert.strictEqual(lo.t.res, cfg.CFG.clamp.res[0], 'res negativa -> clamp basso');
  const nan = new Cell(0, 0, 'prey', { ...base, res: 'abc' });
  assert.strictEqual(nan.t.res, 0, 'res non numerica -> 0');
  old.destroy(); hi.destroy(); lo.destroy(); nan.destroy();
});
ok('resistenza: infectChanceFor scala con la resistenza del ricevente', () => {
  const ic = cfg.CFG.disease.infectChance;
  assert.strictEqual(infectChanceFor(0), ic, 'res=0 -> infezione base');
  assert.ok(Math.abs(infectChanceFor(0.5) - ic * 0.5) < 1e-12, 'res=0.5 -> rischio dimezzato');
  assert.ok(infectChanceFor(cfg.CFG.clamp.res[1]) < ic * 0.11, 'res max -> rischio ridotto oltre l\'89%');
  assert.strictEqual(infectChanceFor(undefined), ic, 'res assente -> infezione base');
  assert.strictEqual(infectChanceFor(NaN), ic, 'res NaN -> infezione base');
});
ok('resistenza: costo metabolico deterministico (ratio decay esatto)', () => {
  clearWorld();
  ST.storm = null;                        // niente meteo che alteri il decay
  const D = cfg.CFG.disease;
  // due prede isolate (400u: fuori dal raggio crowd/contagio), stessa energia
  const mk = (res, x) => {
    const c = new Cell(x, 0, 'prey', { speed: 0, size: 2, sense: 200, eff: 1, hue: 160, res });
    c.energy = 100; preyCells.push(c); return c;
  };
  const a = mk(0, 1000), b = mk(0.5, 1400);
  for (let i = 0; i < 10; i++) { a.tick(0.1); b.tick(0.1); }
  const ratio = (100 - b.energy) / (100 - a.energy);
  const expect = 1 + 0.5 * D.resCost;     // decay × (1 + res·resCost)
  assert.ok(Math.abs(ratio - expect) < 1e-9, `ratio decay ${ratio} != atteso ${expect}`);
  a.destroy(); b.destroy();
  clearWorld(); seed();
});
ok('resistenza: sollievo sintomi da infetti (decay-extra ridotto dalla res)', () => {
  clearWorld();
  ST.storm = null;
  const D = cfg.CFG.disease;
  // due prede infette isolate, stessa energia: la res riduce il decay-extra
  const mk = (res, x) => {
    const c = new Cell(x, 0, 'prey', { speed: 0, size: 2, sense: 200, eff: 1, hue: 160, res });
    c.inf = 30; c.energy = 100; preyCells.push(c); return c;
  };
  const a = mk(0, 1000), b = mk(0.5, 1400);
  for (let i = 0; i < 10; i++) { a.tick(0.1); b.tick(0.1); }
  // decay atteso: base × decayMulEff × (1 + res·resCost); res=0 → decayMul pieno
  const mulA = D.decayMul;                                    // res 0: nessun sollievo
  const mulB = 1 + (D.decayMul - 1) * (1 - 0.5 * D.resSymptom);
  const expect = (mulB * (1 + 0.5 * D.resCost)) / (mulA * 1);
  const ratio = (100 - b.energy) / (100 - a.energy);
  assert.ok(Math.abs(ratio - expect) < 1e-9, `ratio decay infetti ${ratio} != atteso ${expect}`);
  assert.ok(mulB < mulA, 'il sollievo sintomi deve ridurre il decay-extra');
  a.destroy(); b.destroy();
  clearWorld(); seed();
});
ok('resistenza: eredità con mutazione + clamp alla divisione', () => {
  clearWorld();
  const base = { speed: 20, size: 2, sense: 50, eff: 1.2, hue: 160 };
  const p = new Cell(0, 0, 'prey', { ...base, res: 0.4 });
  p.age = p.t.maxAge * 0.5;               // adulto (gate di maturità: juvenile non si divide)
  p.energy = cfg.CFG.splitEnergy;         // sopra soglia: divide() genera il figlio
  p.divide();
  assert.strictEqual(preyCells.length, 1, 'un figlio deve essere nato');
  const child = preyCells[0];
  assert.ok(child.t.res >= 0.4 * 0.9 - 1e-12 && child.t.res <= 0.4 * 1.1 + 1e-12,
    'res ereditata con mutazione ±10%: ' + child.t.res);
  child.destroy();
  // clamp: dalla res massima non può nascere oltre clamp.res
  const q = new Cell(10, 0, 'prey', { ...base, res: cfg.CFG.clamp.res[1] });
  q.age = q.t.maxAge * 0.5;               // adulto
  q.energy = cfg.CFG.splitEnergy;
  q.divide();
  const c2 = preyCells[1];
  assert.ok(c2.t.res <= cfg.CFG.clamp.res[1] + 1e-12, 'res del figlio oltre il clamp: ' + c2.t.res);
  c2.destroy(); p.destroy(); q.destroy();
  clearWorld(); seed();
});

