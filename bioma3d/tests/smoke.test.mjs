// Smoke test Bioma 3D — come lanciarlo (dalla root del progetto):
//   node tests/smoke.test.mjs
// Strategia: (1) unit test puro su grid.js e config.js (RNG deterministico);
// (2) test di simulazione con loader (tests/hooks.mjs) che mappa 'three' e
// './scene.js' su stub headless (tests/stubs/), poi 300 tick di sim(1/30);
// (3) round-trip di persistence.js su un finto localStorage globale.
import { registerHooks } from 'node:module';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(new URL('.', import.meta.url)));

// finto localStorage PRIMA di importare config.js (legge il seed all'avvio)
const mem = new Map();
globalThis.localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
  clear: () => mem.clear(),
};

registerHooks(await import(pathToFileURL(path.join(root, 'tests/hooks.mjs')).href));

let pass = 0;
function ok(name, fn) {
  try { fn(); console.log('  ok - ' + name); pass++; }
  catch (e) { console.error('  FAIL - ' + name + ': ' + e.message); process.exitCode = 1; }
}

/* ---------- 1. grid.js (modulo puro) ---------- */
console.log('grid.js');
const { SpatialGrid } = await import(pathToFileURL(path.join(root, 'js/grid.js')).href);
ok('insert/query/radius', () => {
  const g = new SpatialGrid(10, 100);
  const a = { x: 0, z: 0 }, b = { x: 90, z: 90 }, c = { x: 5, z: 5 };
  g.insert(a); g.insert(b); g.insert(c);
  let hit = [];
  g.query(0, 0, 10, o => hit.push(o));
  assert.ok(hit.includes(a) && hit.includes(c));
  assert.ok(!hit.includes(b), 'lontano non deve comparire');
});
ok('remove', () => {
  const g = new SpatialGrid(10, 100);
  const a = { x: 3, z: 4 };
  g.insert(a);
  g.remove(a);
  let n = 0;
  g.query(3, 4, 10, () => n++);
  assert.strictEqual(n, 0);
});
ok('boundary (fuori griglia non crasha)', () => {
  const g = new SpatialGrid(10, 50);
  g.insert({ x: 1e6, z: -1e6 });
  let n = 0;
  g.query(0, 0, 20, () => n++);
  assert.ok(n >= 0);
  g.query(1e6, -1e6, 5, () => {});
});
ok('rebuild sostituisce il contenuto', () => {
  const g = new SpatialGrid(10, 100);
  g.insert({ x: 0, z: 0 });
  g.rebuild([{ x: 50, z: 50 }]);
  let found = false;
  g.query(50, 50, 5, () => { found = true; });
  assert.ok(found);
  g.query(0, 0, 5, o => assert.fail('vecchio oggetto ancora in griglia'));
});

/* ---------- 2. config.js RNG deterministico ---------- */
console.log('config.js RNG');
const cfg = await import(pathToFileURL(path.join(root, 'js/config.js')).href);
ok('stesso seed -> stessa sequenza', () => {
  cfg.setSeed(12345);
  const s1 = Array.from({ length: 50 }, () => cfg.rng());
  cfg.setSeed(12345);
  const s2 = Array.from({ length: 50 }, () => cfg.rng());
  assert.deepStrictEqual(s1, s2);
  assert.notDeepStrictEqual(s1, Array.from({ length: 50 }, () => cfg.rng()));
});
ok('getSeed/setSeed coerenti', () => {
  cfg.setSeed(777);
  assert.strictEqual(cfg.getSeed(), 777);
});

/* ---------- 3. simulazione con stub (300 tick) ---------- */
console.log('simulazione (stub three/scene)');
const { sim, resetSim, updateAverages } = await import(pathToFileURL(path.join(root, 'js/sim.js')).href);
const { ST, preyCells, predCells, decCells, foodList, carcasses } = await import(pathToFileURL(path.join(root, 'js/state.js')).href);
const { gridPrey, gridFood } = await import(pathToFileURL(path.join(root, 'js/grid.js')).href);
const { seed, spawnFoodIfNeeded } = await import(pathToFileURL(path.join(root, 'js/entities.js')).href);

ok('seed iniziale: popolazioni presenti', () => {
  resetSim();
  assert.ok(preyCells.length > 0 && predCells.length > 0 && decCells.length > 0);
  assert.ok(foodList.length > 0);
});
ok('300 tick senza crash, popolazione > 0', () => {
  for (let i = 0; i < 300; i++) sim(1 / 30);
  const pop = preyCells.length + predCells.length + decCells.length;
  assert.ok(pop > 0, 'popolazione estinta dopo 300 tick');
  assert.ok(isFinite(ST.simT));
});
ok('griglia coerente con le prede', () => {
  gridPrey.rebuild(preyCells);
  let missing = 0;
  for (const c of preyCells) {
    let seen = false;
    gridPrey.query(c.x, c.z, 0.01, o => { if (o === c) seen = true; });
    if (!seen) missing++;
  }
  assert.strictEqual(missing, 0, missing + ' prede non raggiungibili via query');
});
ok('media tratti aggiornata (ST.avg)', () => {
  updateAverages();
  for (const k of ['preySpeed', 'preyEff', 'preySize', 'predSpeed', 'predEff', 'decSpeed']) {
    assert.ok(typeof ST.avg[k] === 'number' && isFinite(ST.avg[k]), 'ST.avg.' + k + ' non numerica');
  }
});

ok('MAJOR-1: a cap l\'accumulatore cibo non cresce (niente burst al rilascio)', () => {
  resetSim();
  cfg.setSeed(99);
  for (let i = 0; i < 10; i++) spawnFoodIfNeeded(10);       // saturazione prolungata a cap
  assert.strictEqual(foodList.length, cfg.CFG.maxFood, 'cap non raggiunto');
  for (let i = 0; i < 5; i++) foodList.pop().destroy();     // 5 posti liberi
  spawnFoodIfNeeded(0.001);                                 // tick brevissimo: col bug spawnerebbe ~5+
  const grew = foodList.length - (cfg.CFG.maxFood - 5);
  assert.ok(grew <= 2, 'burst di ' + grew + ' food in un tick (accumulatore non clampato)');
});

/* ---------- 4. persistence round-trip ---------- */
console.log('persistence.js');
const { saveState, loadState, hasSaved } = await import(pathToFileURL(path.join(root, 'js/persistence.js')).href);
ok('save/load round-trip', () => {
  assert.ok(hasSaved() === false || typeof hasSaved() === 'boolean');
  const np = preyCells.length, nd = decCells.length, nf = foodList.length;
  const seedBefore = cfg.getSeed();
  saveState();
  assert.ok(hasSaved(), 'dopo save deve esserci un salvataggio');
  // corrompiamo le popolazioni e ricarichiamo
  preyCells.length = 0; decCells.length = 0; foodList.length = 0;
  assert.ok(loadState() === true, 'loadState deve ritornare true');
  assert.strictEqual(preyCells.length, np);
  assert.strictEqual(decCells.length, nd);
  assert.strictEqual(foodList.length, nf);
  assert.strictEqual(cfg.getSeed(), seedBefore);
});
ok('loadState su formato corrotto ritorna false senza lanciare', () => {
  globalThis.localStorage.setItem('bioma3d.save.v1', '{cor rotto!!!');
  assert.strictEqual(loadState(), false);
  globalThis.localStorage.setItem('bioma3d.save.v1', JSON.stringify({ foo: 1 }));
  assert.strictEqual(loadState(), false);
  globalThis.localStorage.removeItem('bioma3d.save.v1');
  assert.strictEqual(loadState(), false);
});

console.log('\n' + pass + ' test superati' + (process.exitCode ? ' (alcuni FALLITI)' : ' — tutto verde'));
