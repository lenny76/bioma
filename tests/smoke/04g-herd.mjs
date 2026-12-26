import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- 4g. branco delle prede (coesione + predazione ai margini) ---------- */
console.log('branco prede');

ok('branco: la coesione contrae il gruppo (griglia 3x3 su terra ferma e PIANA)', () => {
  clearWorld();
  // centro "piatto": tutti e 9 i punti della griglia 3x3 (passo 20 > sepR 14,
  // quindi separazione fuori gioco: qui misuriamo solo coesione/jitter).
  // issue #8: anche slopeAt <= 0.10 — su un versato lo steering "preferenza
  // valli" (valleyW) spinge le celle in basso di proposito: misurerebbe il
  // relieue, non il branco (misurato: griglia su collina -> il gruppo si
  // allarga; su piano -> si contrae).
  const OK = (x, z) => terrain.heightAt(x, z) >= cfg.WATER_Y + 0.8 && !terrain.nearRiver(x, z, 5)
    && terrain.slopeAt(x, z) <= 0.10;
  let cx = 0, cz = 0, found = false;
  // issue #8bis: scan ±1200 (il terreno più alto ha il centro di alcuni seed
  // tutto in colline: ±400 non bastava più a trovare una griglia PIANA)
  for (let x = -1200; x <= 1200 && !found; x += 50) {
    for (let z = -1200; z <= 1200 && !found; z += 50) {
      found = true;
      for (let dx = -20; dx <= 20 && found; dx += 20)
        for (let dz = -20; dz <= 20; dz += 20)
          if (!OK(x + dx, z + dz)) { found = false; break; }
      if (found) { cx = x; cz = z; }
    }
  }
  assert.ok(found, 'area di terra ferma trovata');
  const dt = 1 / 30;
  for (let dx = -20; dx <= 20; dx += 20)
    for (let dz = -20; dz <= 20; dz += 20)
      preyCells.push(new Cell(cx + dx, cz + dz, 'prey'));
  // worst case deterministico: tutte le direzioni verso l'esterno — l'allineamento
  // iniziale combatte la coesione; se il gruppo si contrae così, la coesione c'è
  for (const c of preyCells) c.heading = Math.atan2(c.z - cz, c.x - cx);
  const spread = () => {
    let mx = 0, mz = 0;
    for (const c of preyCells) { mx += c.x; mz += c.z; }
    mx /= preyCells.length; mz /= preyCells.length;
    let s = 0;
    for (const c of preyCells) s += Math.hypot(c.x - mx, c.z - mz);
    return s / preyCells.length;
  };
  const d0 = spread();
  for (let t = 0; t < 60; t++) { gridPrey.rebuild(preyCells); for (const c of preyCells) c.move(dt); }
  const d1 = spread();
  assert.ok(d1 < d0 - 0.7, `il gruppo si contrae: ${d0.toFixed(2)} -> ${d1.toFixed(2)}`);
  preyCells.length = 0;
});

ok('branco: il predatore sceglie il ritardatario, non il centro del branco', () => {
  clearWorld();
  const a = new Cell(30, 0, 'prey'); a.nbr = 1;    // isolato: score 30 + 2
  const b = new Cell(30, 2, 'prey'); b.nbr = 12;   // centro branco: score 30 + 24
  preyCells.push(a, b);
  gridPrey.rebuild(preyCells);
  const p = new Cell(0, 0, 'pred');
  assert.strictEqual(pickPredTarget(p), a, 'target = isolato (predExpose premia i margini)');
  preyCells.length = 0;
});

