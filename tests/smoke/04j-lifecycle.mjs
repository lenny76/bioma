import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- profondità ecologica: ciclo di vita (maturità + riproduzione
   stagionale) e ciclo dei nutrienti (carcasse → suolo). La maturità è derivata
   da maxAge (persistito): nessun bump di save. ---------- */
console.log('ecologia: ciclo di vita + nutrienti');

ok('nutrienti: enrichVeg alza la vitalità del suolo, con tetto fertCap', () => {
  veg.resetVegField();                          // v = base ovunque
  const v0 = veg.vegVAt(0, 0);
  veg.enrichVeg(0, 0, 0.1);
  const v1 = veg.vegVAt(0, 0);
  assert.ok(v1 > v0, 'enrichVeg alza v: ' + v0 + ' -> ' + v1);
  for (let i = 0; i < 20; i++) veg.enrichVeg(0, 0, 0.5);   // arricchimenti ripetuti
  assert.ok(veg.vegVAt(0, 0) <= cfg.CFG.eco.fertCap + 1e-9,
    'v oltre il tetto fertCap: ' + veg.vegVAt(0, 0));
  veg.resetVegField();
});

ok('nutrienti: una carcassa che scade arricchisce il suolo (loop morte → suolo)', () => {
  clearWorld();
  veg.resetVegField();
  const s = spawnOnLand();
  const k = new Carcass(s.x, s.z, 40);
  carcasses.push(k);
  const v0 = veg.vegVAt(s.x, s.z);
  k.life = cfg.CFG.carcassLife + 1;             // scaduta: ramo di decomposizione
  updateCarcasses(0.001);
  assert.ok(!carcasses.includes(k), 'carcassa rimossa alla scadenza');
  const v1 = veg.vegVAt(s.x, s.z);
  assert.ok(v1 > v0, 'il suolo si arricchisce: ' + v0 + ' -> ' + v1);
  clearWorld();
  veg.resetVegField();
});

ok('ciclo di vita: il gate di maturità blocca la divisione dei juvenile', () => {
  clearWorld();
  const s = spawnOnLand();
  const p = new Cell(s.x, s.z, 'prey');
  preyCells.push(p);
  p.energy = cfg.CFG.splitEnergy;
  // juvenile (age=0): divide() non produce figli e NON spreca energia
  p.divide();
  assert.strictEqual(preyCells.length, 1, 'il juvenile non si divide');
  assert.strictEqual(p.energy, cfg.CFG.splitEnergy, 'energia conservata (nessun dimezzamento)');
  // adulto (age ≥ maxAge × matureFrac): stessa energia → divide
  p.age = p.t.maxAge * cfg.CFG.life.matureFrac;
  p.divide();
  assert.strictEqual(preyCells.length, 2, "l'adulto si divide");
  assert.ok(p.energy < cfg.CFG.splitEnergy, "l'energia del genitore si dimezza");
  const child = preyCells.find(c => c !== p);
  assert.strictEqual(child.age, 0, 'il child nasce juvenile');
  assert.ok(!child.isMature(), 'il child non è maturo (age=0)');
  for (const c of preyCells) c.destroy();
  preyCells.length = 0;
});

ok('riproduzione stagionale: primavera boom, inverno busta (soglia modulata)', () => {
  clearWorld();
  const s = spawnOnLand();
  const w = new Cell(s.x, s.z, 'prey');
  preyCells.push(w);
  w.t.speed = 0;                                // ferma: nessuna derivà da move()
  w.t.maxAge = 300;
  w.age = 150;                                  // adulta (gate di maturità superato)
  w.energy = cfg.CFG.splitEnergy;               // al cap morbido
  // inverno (repro < 1): soglia sopra il cap → nessuna divisione, energia intatta
  ST.seasonIdx = 3;
  w.tick(1 / 1000);
  assert.strictEqual(preyCells.length, 1, 'inverno: energia al cap, nessuna divisione');
  assert.ok(w.energy > cfg.CFG.splitEnergy * 0.99, 'energia intatta (nessun dimezzamento)');
  // primavera (repro > 1): soglia sotto il cap → stessa energia → divisione
  ST.seasonIdx = 0;
  w.tick(1 / 1000);
  assert.strictEqual(preyCells.length, 2, 'primavera: stessa energia → divisione');
  for (const c of preyCells) c.destroy();
  preyCells.length = 0;
  veg.resetVegField();
  ST.seasonIdx = 0;
});

