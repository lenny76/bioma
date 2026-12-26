import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- 5. persistence round-trip ---------- */
console.log('persistence.js');
const { saveState, loadState, hasSaved } = await import(pathToFileURL(path.join(root, 'js/persistence.js')).href);
ok('save/load round-trip', () => {
  assert.ok(hasSaved() === false || typeof hasSaved() === 'boolean');
  const np = preyCells.length, nd = decCells.length, ns = scavCells.length, nf = foodList.length;
  const seedBefore = cfg.getSeed();
  saveState();
  assert.ok(hasSaved(), 'dopo save deve esserci un salvataggio');
  // corrompiamo le popolazioni e ricarichiamo
  preyCells.length = 0; decCells.length = 0; scavCells.length = 0; foodList.length = 0;
  assert.ok(loadState() === true, 'loadState deve ritornare true');
  assert.strictEqual(preyCells.length, np);
  assert.strictEqual(decCells.length, nd);
  assert.strictEqual(scavCells.length, ns);
  assert.strictEqual(foodList.length, nf);
  assert.strictEqual(cfg.getSeed(), seedBefore);
});
ok('save/load conserva lo stato RNG', () => {
  const s0 = cfg.getRngState();
  saveState();
  cfg.setSeed(5); cfg.rng();              // seed e flusso disturbati
  assert.strictEqual(loadState(), true);
  assert.strictEqual(cfg.getRngState(), s0);
});
ok('loadState su formato corrotto ritorna false senza lanciare', () => {
  globalThis.localStorage.setItem('bioma3d.save.v1', '{corrotto!!!');
  assert.strictEqual(loadState(), false);
  globalThis.localStorage.setItem('bioma3d.save.v1', JSON.stringify({ foo: 1 }));
  assert.strictEqual(loadState(), false);
  globalThis.localStorage.removeItem('bioma3d.save.v1');
  assert.strictEqual(loadState(), false);
});
ok('save di una versione precedente (senza v o v<8) viene scartato', () => {
  saveState();
  const key = 'bioma3d.save.v1';
  const raw = JSON.parse(globalThis.localStorage.getItem(key));
  assert.strictEqual(raw.v, 8, 'il save deve portare v:8');
  delete raw.v;
  globalThis.localStorage.setItem(key, JSON.stringify(raw));
  assert.strictEqual(loadState(), false, 'save senza v deve essere scartato (terreno vecchio)');
  raw.v = 6;
  globalThis.localStorage.setItem(key, JSON.stringify(raw));
  assert.strictEqual(loadState(), false, 'save v6 deve essere scartato (pre-issue #10: celle senza età)');
  raw.v = 7;
  globalThis.localStorage.setItem(key, JSON.stringify(raw));
  assert.strictEqual(loadState(), false, 'save v7 deve essere scartato (pre-issue #11: celle senza sete)');
  globalThis.localStorage.removeItem(key);
});
ok('load scarta cibo/carcasse finite sott\'acqua nel terreno rigenerato (issue #8)', () => {
  // il load ri-inizializza il terreno dal seed del save (777): un save vecchio
  // può avere cibo/carcasse dove il NUOVO mondo è acqua — irraggiungibili.
  terrain.initTerrain(777);
  let wet = null, dry = null;
  for (let i = 0; i < 6000 && !(wet && dry); i++) {
    const x = (cfg.rng() * 2 - 1) * cfg.WORLD * 0.8, z = (cfg.rng() * 2 - 1) * cfg.WORLD * 0.8;
    const h = terrain.heightAt(x, z);
    if (!wet && h <= cfg.WATER_Y + 0.3) wet = { x, z };
    if (!dry && h >= cfg.WATER_Y + 1) dry = { x, z };
  }
  assert.ok(wet && dry, 'mondo 777: servono un punto sommerso e uno emerso');
  saveState();
  const key = 'bioma3d.save.v1';
  const raw = JSON.parse(globalThis.localStorage.getItem(key));
  raw.food.push({ x: wet.x, z: wet.z });
  raw.carc.push({ x: wet.x, z: wet.z, life: 1, hue: 40 });
  raw.food.push({ x: dry.x, z: dry.z });            // controllo positivo: su terra entra
  globalThis.localStorage.setItem(key, JSON.stringify(raw));
  assert.strictEqual(loadState(), true);
  assert.ok(!foodList.some(f => f.x === wet.x && f.z === wet.z), 'cibo sommerso non scartato');
  assert.ok(!carcasses.some(k => k.x === wet.x && k.z === wet.z), 'carcassa sommersa non scartata');
  assert.ok(foodList.some(f => f.x === dry.x && f.z === dry.z), 'cibo emerso scartato per errore');
});
ok('resistenza: round-trip di persistenza del tratto (issue #6)', () => {
  clearWorld();
  const c = new Cell(0, 0, 'prey', { speed: 20, size: 2, sense: 50, eff: 1.2, hue: 160, res: 0.37 });
  preyCells.push(c);
  saveState();
  preyCells.length = 0;                   // corrompiamo e ricarichiamo
  assert.strictEqual(loadState(), true);
  assert.strictEqual(preyCells.length, 1);
  assert.ok(Math.abs(preyCells[0].t.res - 0.37) < 1e-12, 'res deve sopravvivere al round-trip: ' + preyCells[0].t.res);
  clearWorld(); seed();
});

