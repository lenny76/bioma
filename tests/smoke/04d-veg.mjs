import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- 4d. issue #4 — js/veg.js (piani di vegetazione puri) ---------- */
console.log('veg.js (issue #4)');
terrain.initTerrain(4242);
const planA = veg.planVegetation();

ok('veg: piano deterministico (stesso seed = stesso piano)', () => {
  assert.deepStrictEqual(planA, veg.planVegetation());
});

ok('veg: non consuma il flusso RNG di simulazione', () => {
  const s0 = cfg.getRngState();
  veg.planVegetation();
  assert.strictEqual(cfg.getRngState(), s0, 'planVegetation ha toccato lo stato RNG');
});

ok('veg: tutte le categorie rispettano le cap', () => {
  for (const k of Object.keys(veg.VEG_CAPS)) {
    assert.ok(planA[k].length <= veg.VEG_CAPS[k], k + ': ' + planA[k].length + ' > cap ' + veg.VEG_CAPS[k]);
  }
});

ok('veg: categorie popolate (massi = regressione: soglia antica h>=2.5 => sempre 0)', () => {
  assert.ok(planA.trees.length > 1500, 'pini: ' + planA.trees.length);
  assert.ok(planA.rocks.length > 100, 'massi: ' + planA.rocks.length);
  assert.ok(planA.bushes.length > 800, 'cespugli: ' + planA.bushes.length);
  assert.ok(planA.grass.length > 1500, 'erba: ' + planA.grass.length);
  assert.ok(planA.flowers.length > 300, 'fiori: ' + planA.flowers.length);
  assert.ok(planA.stumps.length > 100, 'ceppi: ' + planA.stumps.length);
  assert.ok(planA.outcrops.length > 50, 'affioramenti: ' + planA.outcrops.length);
  assert.ok(planA.reeds.length > 50, 'canne: ' + planA.reeds.length);
  assert.ok(planA.willows.length > 5, 'salici: ' + planA.willows.length);
});

ok('veg: nulla piazzato sott\'acqua; colori fiori nella palette', () => {
  for (const k of Object.keys(veg.VEG_CAPS)) {
    for (const it of planA[k]) {
      assert.ok(terrain.heightAt(it.x, it.z) > cfg.WATER_Y,
        k + ' sommerso a (' + it.x.toFixed(0) + ',' + it.z.toFixed(0) + ')');
    }
  }
  for (const f of planA.flowers) {
    assert.ok(f.col >= 0 && f.col < veg.FLOWER_COLORS.length, 'col fiori fuori palette: ' + f.col);
  }
});

ok('veg: bosco/massi/affioramenti fuori dal fiume; canne e salici agganciati ad esso', () => {
  for (const t of planA.trees) assert.ok(!terrain.nearRiver(t.x, t.z, 30), 'pino nel letto fiume');
  for (const r of planA.rocks) assert.ok(!terrain.nearRiver(r.x, r.z, 3), 'masso nel letto fiume');
  for (const o of planA.outcrops) assert.ok(!terrain.nearRiver(o.x, o.z, 12), 'affioramento nel letto fiume');
  // canne/salici: distanza dalla polilinea fluviale più vicina <= banda +
  // margine stationamento (~10u lungo la polilinea) — a caso fallirebbe
  const minDistToRiver = (x, z) => {
    let m = Infinity;
    for (const pts of terrain.rivers) for (const p of pts) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < m) m = d;
    }
    return m;
  };
  assert.ok(terrain.rivers.length > 0, 'seed 4242 deve avere fiumi');
  for (const r of planA.reeds) assert.ok(minDistToRiver(r.x, r.z) <= 40, 'canna a ' + minDistToRiver(r.x, r.z).toFixed(0) + 'u dal fiume');
  for (const w of planA.willows) assert.ok(minDistToRiver(w.x, w.z) <= 62, 'salice a ' + minDistToRiver(w.x, w.z).toFixed(0) + 'u dal fiume');
});

ok('veg: ceppi derivati dai pini (entro 14u dal pino madre)', () => {
  for (const s of planA.stumps) {
    let nearest = Infinity;
    for (const t of planA.trees) {
      const d = Math.hypot(t.x - s.x, t.z - s.z);
      if (d < nearest) nearest = d;
      if (nearest <= 14) break;
    }
    assert.ok(nearest <= 14, 'ceppo isolato: pino più vicino a ' + nearest.toFixed(1) + 'u');
  }
});

ok('veg: seed diverso => piano diverso (il seed guida il paesaggio)', () => {
  terrain.initTerrain(99);
  const p99 = veg.planVegetation();
  assert.notStrictEqual(planA.trees[0].x, p99.trees[0].x, 'primo pino identico su seed diversi');
  terrain.initTerrain(4242);               // ripristina il mondo dei test
});

