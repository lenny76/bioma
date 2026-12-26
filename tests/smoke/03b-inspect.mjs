import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- 3b. inspect.js — ispezione del terreno (issue #5: scheda zona) ---------- */
console.log('inspect.js (ispezione terreno)');
const { zoneInfo, foodNear, foodLabel, biomeLabel, heightClass, INSPECT_FOOD_R } =
  await import(pathToFileURL(path.join(root, 'js/inspect.js')).href);

ok('riverDistAt: deterministico + vicino al fiume + Infinity lontano', () => {
  const p = terrain.rivers[0][0];                 // punto del centro fiume (seed 4242: 3 fiumi)
  const d1 = terrain.riverDistAt(p.x, p.z), d2 = terrain.riverDistAt(p.x, p.z);
  assert.strictEqual(d1, d2, 'stesso punto -> stessa distanza');
  assert.ok(d1 < cfg.RIVER_W, 'sul letto fiume la distanza deve essere < RIVER_W');
  assert.strictEqual(terrain.riverDistAt(1000, 1000), Infinity, 'fuori influenza = Infinity');
});

ok('zoneInfo: coerente con heightAt/moistureAt e deterministico', () => {
  const a = zoneInfo(10, -20), b = zoneInfo(10, -20);
  assert.strictEqual(a.h, terrain.heightAt(10, -20));
  assert.strictEqual(a.moisture, terrain.moistureAt(10, -20));
  assert.deepStrictEqual(a, b, 'stesso stato -> stessa scheda');
  assert.ok(a.moisture >= 0 && a.moisture <= 1, 'umidità fuori [0,1]');
});

ok('zoneInfo: punto sommerso -> scheda acqua (depth > 0)', () => {
  let wp = null;                                  // cerca il mare scandendo verso l'esterno
  // issue #8: l'isola nuova è più grande (terra ~44% del quadrato vs ~18%) —
  // il mare profondo parte oltre 1200u (misurato: prima cella < WATER_Y−1 a
  // ~1335u su seed 4242); la scansione arriva a 2000 (copertura heightmap).
  for (let r = 50; r < 2000; r += 5) {
    if (terrain.heightAt(r, 0) < cfg.WATER_Y - 1) { wp = { x: r, z: 0 }; break; }
  }
  assert.ok(wp, 'nessun punto sommerso trovato');
  const info = zoneInfo(wp.x, wp.z);
  assert.ok(info.water, 'punto sotto WATER_Y deve essere acqua');
  assert.ok(info.depth > 1, 'profondità attesa > 1u');
  assert.strictEqual(info.heightClass, 'sommersa');
});

ok('zoneInfo: punto emerso -> terra (depth = 0, bioma valido)', () => {
  let lp = null;
  for (let r = 0; r < 400; r += 2) {
    if (terrain.heightAt(r, 0) > 0.2) { lp = { x: r, z: 0 }; break; }
  }
  assert.ok(lp, 'nessun punto emerso trovato');
  const info = zoneInfo(lp.x, lp.z);
  assert.ok(!info.water && info.depth === 0, 'terra emersa: depth = 0');
  assert.ok(['arido', 'sub-umido', 'umido'].includes(info.biome), 'bioma sconosciuto: ' + info.biome);
});

ok('etichette: heightClass/biomeLabel/foodLabel alle soglie', () => {
  assert.strictEqual(heightClass(cfg.WATER_Y - 0.1), 'sommersa');
  assert.strictEqual(heightClass(-1.0), 'spiaggia');
  assert.strictEqual(heightClass(0.5), 'piana');
  assert.strictEqual(heightClass(5), 'collina');
  assert.strictEqual(heightClass(8), 'monte');
  assert.strictEqual(biomeLabel(0.1), 'arido');
  assert.strictEqual(biomeLabel(0.5), 'sub-umido');
  assert.strictEqual(biomeLabel(0.9), 'umido');
  assert.strictEqual(foodLabel(0), 'assente');
  assert.strictEqual(foodLabel(4), 'scarso');
  assert.strictEqual(foodLabel(14), 'moderato');
  assert.strictEqual(foodLabel(15), 'abbondante');
});

ok('foodNear: conta solo cibo non mangiato nel raggio (foodList, non gridFood)', () => {
  const x = 30, z = -40;
  const base = foodNear(x, z);
  const added = [];
  for (let i = 0; i < 3; i++) { const f = { x: x + i * 0.5, z, eaten: false }; foodList.push(f); added.push(f); }
  assert.strictEqual(foodNear(x, z), base + 3, 'cibo nel raggio non contato');
  added[2].eaten = true;
  assert.strictEqual(foodNear(x, z), base + 2, 'cibo mangiato non deve contare');
  const far = { x: x + INSPECT_FOOD_R + 10, z, eaten: false }; foodList.push(far); added.push(far);
  assert.strictEqual(foodNear(x, z), base + 2, 'cibo fuori raggio non deve contare');
  for (const f of added) { const i = foodList.indexOf(f); if (i >= 0) foodList.splice(i, 1); }
  assert.strictEqual(foodNear(x, z), base, 'pulizia: il conteggio torna al baseline');
});

ok('zoneInfo: moltiplicatore cibo = stagione × meteo (sereno e tempesta)', () => {
  const season = cfg.SEASONS[ST.seasonIdx];
  ST.storm = null;
  let info = zoneInfo(0, 0);
  assert.strictEqual(info.foodMul, season.foodMul, 'sereno: wxFoodMul = 1');
  assert.strictEqual(info.wxFoodMul, 1);
  assert.strictEqual(info.wxType, null);
  ST.storm = { type: 'storm' };
  info = zoneInfo(0, 0);
  assert.strictEqual(info.foodMul, season.foodMul * cfg.CFG.weather.types.storm.food);
  assert.strictEqual(info.wxType, 'storm');
  ST.storm = null;                                // ripristino: i test seguenti si aspettano sereno
});

