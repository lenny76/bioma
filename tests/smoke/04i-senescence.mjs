import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- senescenza (issue #10): le celle invecchiano e muoiono di vecchiaia ---------- */
console.log('senescenza (issue #10)');

ok('#10: age incrementa per tick; a maxAge morte senile + ST.aged', () => {
  clearWorld();
  const s = spawnOnLand();
  const c = new Cell(s.x, s.z, 'prey');
  preyCells.push(c);
  c.t.maxAge = 1;                              // vita breve per il test
  const a0 = ST.aged;
  c.tick(0.5);
  assert.ok(Math.abs(c.age - 0.5) < 1e-9, 'age += dt: ' + c.age);
  assert.ok(!c.dead, 'sotto maxAge: la cella è viva');
  c.tick(0.6);
  assert.ok(c.dead, 'age >= maxAge: morte senile');
  assert.strictEqual(ST.aged, a0 + 1, 'ST.aged incrementa di 1');
  for (const x of preyCells) x.destroy();
  preyCells.length = 0;
});

ok('#10: la morte senile lascia la carcassa (loop di cleanup di sim.js)', () => {
  clearWorld();
  const s = spawnOnLand();
  const c = new Cell(s.x, s.z, 'prey');
  c.t.maxAge = 0.5;
  preyCells.push(c);
  const a0 = ST.aged, k0 = carcasses.length;
  sim(0.6);                                    // un tick: la senescente muore, il loop la ricicla
  assert.ok(!preyCells.includes(c), 'cella morta rimossa dal listino');
  assert.ok(carcasses.length > k0, 'carcassa depositata');
  // la carcassa è al punto di MORTE (move() precede il check di senescenza nel tick)
  assert.ok(carcasses.some(k => k.x === c.x && k.z === c.z), 'carcassa nel punto della morte');
  assert.strictEqual(ST.aged, a0 + 1, 'una sola morte senile (le immigrazioni sono neonate)');
});

ok('#10: maxAge ereditato con mutazione + clamp alla divisione; il child nasce fresh', () => {
  clearWorld();
  ST.seasonIdx = 0;                         // primavera: fertilità max, soglia di divisione minima
  const s = spawnOnLand();
  const p = new Cell(s.x, s.z, 'prey');
  preyCells.push(p);
  p.t.maxAge = 300;
  p.age = 150;                              // adulto (gate di maturità: 150 ≥ 300×matureFrac)
  p.energy = cfg.CFG.splitEnergy + 10;         // sopra soglia: divide al tick
  const g0 = ST.generation;
  p.tick(1 / 30);
  assert.ok(ST.generation > g0, 'divisione avvenuta');
  const child = preyCells.find(c => c !== p);
  assert.ok(child, 'child in preyCells');
  // mut() = rand(-1,1)×rand(0.05,0.10): |mut| <= 0.10 → child ∈ [270, 330]
  assert.ok(child.t.maxAge >= 300 * 0.89 && child.t.maxAge <= 300 * 1.11,
    'maxAge child = genitore × (1±mut): ' + child.t.maxAge);
  assert.ok(child.t.maxAge >= cfg.CFG.clamp.maxAge[0] && child.t.maxAge <= cfg.CFG.clamp.maxAge[1],
    'dentro il clamp');
  assert.strictEqual(child.age, 0, 'il child nasce con age=0');
  for (const x of preyCells) x.destroy();
  preyCells.length = 0;
});

ok('#10: nascita con maxAge nel range del tipo + clamp difensivo (fuori range/NaN)', () => {
  const inRange = (c, range) => c.t.maxAge >= range[0] && c.t.maxAge <= range[1];
  const def = new Cell(0, 0, 'prey');
  assert.ok(inRange(def, cfg.CFG.age.prey), 'prede: maxAge nel range: ' + def.t.maxAge);
  const prd = new Cell(0, 0, 'pred');
  assert.ok(inRange(prd, cfg.CFG.age.pred), 'predatori: maxAge nel range: ' + prd.t.maxAge);
  const hi = new Cell(0, 0, 'prey', { maxAge: 99999 });
  assert.strictEqual(hi.t.maxAge, cfg.CFG.clamp.maxAge[1], 'fuori range alto → clamp');
  const lo = new Cell(0, 0, 'prey', { maxAge: -5 });
  assert.strictEqual(lo.t.maxAge, cfg.CFG.clamp.maxAge[0], 'fuori range basso → clamp');
  const na = new Cell(0, 0, 'prey', { maxAge: NaN });
  assert.ok(inRange(na, cfg.CFG.age.prey), 'NaN → default rand nel range: ' + na.t.maxAge);
  for (const c of [def, prd, hi, lo, na]) c.destroy();
});

ok('#10: round-trip di persistenza di age/maxAge/ST.aged', () => {
  clearWorld();
  const c = new Cell(0, 0, 'prey');
  c.t.maxAge = 250;
  c.age = 42.5;
  preyCells.push(c);
  ST.aged = 7;
  saveHandling();
  preyCells.length = 0;                        // corrompiamo e ricarichiamo
  assert.strictEqual(loadHandling(), true);
  assert.strictEqual(preyCells.length, 1);
  assert.ok(Math.abs(preyCells[0].age - 42.5) < 1e-12, 'age ripristinato: ' + preyCells[0].age);
  assert.ok(Math.abs(preyCells[0].t.maxAge - 250) < 1e-12, 'maxAge (tratto) ripristinato');
  assert.strictEqual(ST.aged, 7, 'ST.aged ripristinato');
  clearWorld();
});

