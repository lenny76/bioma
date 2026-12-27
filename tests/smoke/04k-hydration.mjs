import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- idratazione (issue #11): sete, ricerca del fiume, morte da disidratazione ---------- */
console.log('idratazione (issue #11)');

ok('#11: la sete cresce per tick, modulata da stagione e meteo', () => {
  clearWorld();
  ST.seasonIdx = 0; ST.storm = null;
  const s = spawnOnLand();
  // spawnOnLand esclude nearRiver(…, 15): le celle sono ≥21u dal fiume → non bevono mai
  assert.ok(!terrain.nearRiver(s.x, s.z, 15), 'spawn lontano dal fiume (non bevibile)');
  const c = new Cell(s.x, s.z, 'prey');
  c.energy = 50;                               // fascia media: né fame né divisione
  c.t.maxAge = 1e6;
  c.t.speed = 0;                               // ferma: tick() precede move() — posizione fissa
  preyCells.push(c);
  const W = cfg.CFG.water;
  c.tick(1);
  assert.ok(Math.abs(c.thirst - W.rate * W.season[0]) < 1e-12, 'primavera, meteo sereno: ' + c.thirst);
  ST.seasonIdx = 1;                            // estate: asseta di più
  const t1 = c.thirst;
  c.tick(1);
  assert.ok(Math.abs(c.thirst - (t1 + W.rate * W.season[1])) < 1e-9, 'estate: ' + c.thirst);
  ST.storm = { type: 'drought', t: 5, dur: 10, wind: 0 };   // siccità: accelera
  const t2 = c.thirst;
  c.tick(1);
  assert.ok(Math.abs(c.thirst - (t2 + W.rate * W.season[1] * W.wx.drought)) < 1e-9, 'siccità: ' + c.thirst);
  ST.storm = { type: 'rain', t: 5, dur: 10, wind: 0 };      // pioggia: rallenta
  const t3 = c.thirst;
  c.tick(1);
  assert.ok(Math.abs(c.thirst - (t3 + W.rate * W.season[1] * W.wx.rain)) < 1e-9, 'pioggia: ' + c.thirst);
  ST.storm = null; ST.seasonIdx = 0;
  assert.ok(c.thirst > 0 && !c.dead, 'lontano dall\'acqua: viva e assetata');
  clearWorld();
});

ok('#11: dalla sponda (entro drinkPad) tutti e 4 i tipi bevono, sete azzerata', () => {
  clearWorld();
  ST.seasonIdx = 0; ST.storm = null;
  const pad = cfg.CFG.water.drinkPad;
  let spot = null;
  for (let x = -800; x <= 800 && !spot; x += 6)
    for (let z = -800; z <= 800; z += 6)
      if (terrain.nearRiver(x, z, pad)) { spot = { x, z }; break; }
  assert.ok(spot, 'punto entro drinkPad dalla sponda trovato');
  for (const kind of ['prey', 'pred', 'dec', 'scav']) {
    const c = new Cell(spot.x, spot.z, kind);
    c.energy = 50;
    c.t.maxAge = 1e6;
    c.t.speed = 0;                             // ferma: tick() precede move() — resta sulla sponda
    c.thirst = 0.5;
    c.tick(0.5);                               // la sete cresce, poi beve: netto 0
    assert.strictEqual(c.thirst, 0, kind + ': sete azzerata dalla sponda');
    assert.ok(!c.dead, kind + ': nessuna morte dalla sponda');
    c.destroy();
  }
  clearWorld();
});

ok('#11: sete >= 1 → morte da disidratazione + ST.thirsty; precedenza senile > sete > fame', () => {
  clearWorld();
  ST.seasonIdx = 0; ST.storm = null;
  const s = spawnOnLand();
  // morte da sete: party quasi a 1, un tick lo supera
  const c = new Cell(s.x, s.z, 'prey');
  c.energy = 50; c.t.maxAge = 1e6; c.thirst = 0.999;
  preyCells.push(c);
  c.tick(0.5);
  assert.ok(c.dead, 'sete >= 1: morte da disidratazione');
  assert.strictEqual(ST.thirsty, 1, 'ST.thirsty +1');
  // precedenza: la senescenza (programmata) batte la sete
  const c2 = new Cell(s.x + 3, s.z, 'prey');
  c2.energy = 50; c2.t.maxAge = 1; c2.age = 0.9; c2.thirst = 0.999;
  preyCells.push(c2);
  c2.tick(0.5);
  assert.ok(c2.dead);
  assert.strictEqual(ST.aged, 1, 'senile: ST.aged +1');
  assert.strictEqual(ST.thirsty, 1, 'sete non contata (senile vince)');
  // precedenza: la sete batte la fame
  const c3 = new Cell(s.x + 6, s.z, 'prey');
  c3.energy = 0; c3.t.maxAge = 1e6; c3.thirst = 0.999;
  preyCells.push(c3);
  c3.tick(0.5);
  assert.ok(c3.dead);
  assert.strictEqual(ST.thirsty, 2, 'sete: ST.thirsty +1');
  assert.strictEqual(ST.starved, 0, 'fame non contata (sete vince)');
  clearWorld();
});

ok('#11: la morte da disidratazione lascia la carcassa (loop di cleanup di sim.js)', () => {
  clearWorld();
  ST.seasonIdx = 0; ST.storm = null;
  const s = spawnOnLand();
  const c = new Cell(s.x, s.z, 'prey');
  c.energy = 50; c.t.maxAge = 1e6; c.thirst = 0.999;
  preyCells.push(c);
  gridPrey.rebuild(preyCells);
  const k0 = carcasses.length;
  sim(0.5);                                    // un tick: la disidratata muore, il loop la ricicla
  assert.ok(!preyCells.includes(c), 'cella morta rimossa dal listino');
  assert.strictEqual(ST.thirsty, 1, 'ST.thirsty +1');
  assert.ok(carcasses.length > k0, 'carcassa depositata');
  // la carcassa è al punto di MORTE (move() precede il check di sete nel tick)
  assert.ok(carcasses.some(k => k.x === c.x && k.z === c.z), 'carcassa nel punto della morte');
  clearWorld();
});

ok('#11: waterSeekDir — null fuori dalla zona d\'influenza dei fiumi', () => {
  assert.strictEqual(terrain.riverDistAt(1000, 1000), Infinity, 'lontano dai fiumi = Infinity');
  assert.strictEqual(waterSeekDir(1000, 1000, cfg.CFG.water.seekE), null, 'fuori zona: niente steering');
});

ok('#11: waterSeekDir — banda fluviale: direzione unitaria, passo 2u verso il fiume, deterministica', () => {
  const e = cfg.CFG.water.seekE;
  // banda [6.5, 9.5]: oltre il rimbalzo della sponda (6.8), dentro la zona d'influenza.
  // I punti NaN (bordo di cella esatta con Infinity×0) sono esclusi dal confronto.
  const band = [];
  for (let x = -800; x <= 800; x += 7)
    for (let z = -800; z <= 800; z += 7) {
      const d = terrain.riverDistAt(x, z);
      if (d >= 6.5 && d <= 9.5) band.push({ x, z, d });
    }
  assert.ok(band.length >= 10, 'punti di banda sufficienti: ' + band.length);
  for (const p of band.slice(0, 20)) {
    const dir = waterSeekDir(p.x, p.z, e);
    assert.ok(dir, 'punto di banda con d0 finito → direzione non nulla');
    assert.ok(Math.abs(Math.hypot(dir.x, dir.z) - 1) < 1e-9, 'norma unitaria');
    const d2 = terrain.riverDistAt(p.x + dir.x * 2, p.z + dir.z * 2);
    assert.ok(d2 < p.d, 'passo 2u lungo dir diminuisce la distanza: ' +
      p.d.toFixed(2) + ' → ' + d2.toFixed(2));
    assert.deepStrictEqual(waterSeekDir(p.x, p.z, e), dir, 'deterministica');
  }
});

ok('#11: zona d\'influenza estesa (~90u) — il campo distanza e lo steering agiscono anche lontano dalla sponda', () => {
  // regressione: prima il campo copriva solo il letto (±~9u), quindi una cella
  // assetata a 30-60u dal fiume non aveva steering e la UI diceva "nessun fiume".
  let p = null;
  for (let x = -800; x <= 800 && !p; x += 13)
    for (let z = -800; z <= 800 && !p; z += 13) {
      const d = terrain.riverDistAt(x, z);
      if (d >= 30 && d <= 70 && waterSeekDir(x, z, cfg.CFG.water.seekE)) p = { x, z, d };
    }
  assert.ok(p, 'punto lontano dalla sponda ma dentro il raggio di senso');
  const dir = waterSeekDir(p.x, p.z, cfg.CFG.water.seekE);
  assert.ok(Math.abs(Math.hypot(dir.x, dir.z) - 1) < 1e-9, 'direzione unitaria');
  const d0 = terrain.nearestRiverDist(p.x, p.z);
  const d1 = terrain.nearestRiverDist(p.x + dir.x * 5, p.z + dir.z * 5);
  assert.ok(Math.abs(d0 - p.d) < 4, 'campo bilineare coerente con la distanza esatta');
  assert.ok(d1 < d0 - 1, 'passo verso il fiume avvicina: ' + d0.toFixed(1) + ' → ' + d1.toFixed(1));
});

ok('nearestRiverDist — distanza esatta sempre finita, anche oltre il raggio di senso', () => {
  const p = terrain.rivers[0][0];
  assert.ok(terrain.nearestRiverDist(p.x, p.z) < 1e-6, 'sul punto del fiume = 0');
  const far = terrain.nearestRiverDist(1000, 1000);
  assert.ok(Number.isFinite(far) && far > 90, 'lontano: distanza reale finita, non Infinity');
  assert.strictEqual(terrain.riverDistAt(1000, 1000), Infinity, 'il campo di steering resta Infinity fuori raggio');
});

ok('#11: round-trip di persistenza di thirst/ST.thirsty + clamp difensivo', () => {
  clearWorld();
  const s = spawnOnLand();
  const c = new Cell(s.x, s.z, 'prey');
  c.thirst = 0.42;
  preyCells.push(c);
  ST.thirsty = 3;
  saveHandling();
  preyCells.length = 0;                        // corrompiamo e ricarichiamo
  ST.thirsty = 0;
  assert.strictEqual(loadHandling(), true);
  assert.strictEqual(preyCells.length, 1);
  assert.ok(Math.abs(preyCells[0].thirst - 0.42) < 1e-12, 'sete ripristinata: ' + preyCells[0].thirst);
  assert.strictEqual(ST.thirsty, 3, 'ST.thirsty ripristinato');
  // clamp difensivo: th manomesso fuori [0,1] non dà né morte istantanea né sete eterna
  const key = 'bioma3d.save.v1';
  const raw = JSON.parse(globalThis.localStorage.getItem(key));
  raw.prey[0].th = 5;
  globalThis.localStorage.setItem(key, JSON.stringify(raw));
  assert.strictEqual(loadHandling(), true);
  assert.strictEqual(preyCells[0].thirst, 1, 'th=5 → clamp a 1');
  raw.prey[0].th = -2;
  globalThis.localStorage.setItem(key, JSON.stringify(raw));
  assert.strictEqual(loadHandling(), true);
  assert.strictEqual(preyCells[0].thirst, 0, 'th=-2 → clamp a 0');
  clearWorld();
});

ok('branco: stessa seed = stessa run (determinismo con il branco attivo)', () => {
  const hash = () => {
    resetSim();
    for (let t = 0; t < 60; t++) sim(1 / 30);
    let h = 0;
    for (const c of preyCells) h = (h * 31 + Math.round(c.x * 100) + Math.round(c.z * 100) * 7) | 0;
    return h + ':' + preyCells.length;
  };
  cfg.setSeed(31337);
  const a = hash();
  cfg.setSeed(31337);
  const b = hash();
  assert.strictEqual(a, b, 'stesso seed = stesso mondo');
});

