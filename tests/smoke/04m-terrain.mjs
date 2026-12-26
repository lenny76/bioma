import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- 4i. issue #8 — terreno a bande (pianure/colline/montagne) e
   comportamento sensibile alla pendenza: quota nel movimento (salita lenta,
   valli, migrazione stagionale), vantaggio dell'alta quota dei predatori,
   spawn su terreni non ripidi ---------- */
console.log('terreno issue #8');

terrain.initTerrain(4242);

ok('terrain: slopeAt deterministico e in range', () => {
  let maxS = 0;
  for (let i = 0; i < 400; i++) {
    const x = (cfg.rng() * 2 - 1) * cfg.WORLD * 0.8, z = (cfg.rng() * 2 - 1) * cfg.WORLD * 0.8;
    const s = terrain.slopeAt(x, z);
    assert.ok(s >= 0 && s <= 1.5, 'slope fuori range: ' + s);
    assert.strictEqual(terrain.slopeAt(x, z), s, 'slopeAt non deterministico');
    if (s > maxS) maxS = s;
  }
  assert.ok(maxS > 0.2, 'il terreno deve avere pendenze misurabili (max ' + maxS.toFixed(3) + ')');
});

ok('terrain: bande di quota distinte (p95−p5 ≥ 10u, pendenza p95 ≥ 10%, cime > neve)', () => {
  const hs = [], ss = [];
  for (let i = 0; i < 20000; i++) {
    const x = (cfg.rng() * 2 - 1) * cfg.WORLD, z = (cfg.rng() * 2 - 1) * cfg.WORLD;
    const h = terrain.heightAt(x, z);
    if (h >= cfg.WATER_Y + 0.6) { hs.push(h); ss.push(terrain.slopeAt(x, z)); }
  }
  assert.ok(hs.length > 5000, 'campione di terra sufficiente: ' + hs.length);
  hs.sort((a, b) => a - b); ss.sort((a, b) => a - b);
  const q = (arr, p) => arr[Math.floor(p * (arr.length - 1))];
  const p5 = q(hs, 0.05), p95 = q(hs, 0.95);
  assert.ok(p95 - p5 >= 10, 'dislivello p95−p5 = ' + (p95 - p5).toFixed(2) + 'u < 10');
  assert.ok(q(ss, 0.95) >= 0.10, 'pendenza p95 = ' + q(ss, 0.95).toFixed(3) + ' < 0.10');
  assert.ok(q(hs, 0.99) > cfg.SEASONS[3].snowLine, 'le cime devono superare la neve invernale');
});

ok('terrain: 1-3 fiumi per seed, sorgenti in quota', () => {
  assert.ok(terrain.rivers.length >= 1 && terrain.rivers.length <= 3, 'fiumi: ' + terrain.rivers.length);
  for (const pts of terrain.rivers) {
    const h = terrain.heightAt(pts[0].x, pts[0].z);
    assert.ok(h >= 4.5, 'sorgente troppo bassa (non in quota): h=' + h.toFixed(2));
  }
});

ok('slopeSpeedMul: salita rallenta (floor rispettato), piano/discesa = 1', () => {
  const T = cfg.CFG.terrain;
  // cerca un punto in netta salita verso NE (heading fisso) e uno in discesa
  let up = null, down = null;
  for (let i = 0; i < 4000 && !(up && down); i++) {
    const x = (cfg.rng() * 2 - 1) * cfg.WORLD * 0.7, z = (cfg.rng() * 2 - 1) * cfg.WORLD * 0.7;
    const dh = terrain.heightAt(x + Math.cos(0.7) * 12, z + Math.sin(0.7) * 12) - terrain.heightAt(x, z);
    if (!up && dh > 1.0) up = { x, z, dh };
    if (!down && dh <= -0.5) down = { x, z };
  }
  assert.ok(up, 'deve esistere un punto in salita');
  const mul = slopeSpeedMul(up.x, up.z, 0.7);
  const expect = Math.max(T.upSlopeFloor, 1 - T.upSlopeK * (up.dh / 12));
  assert.ok(mul < 1, 'in salita la velocità deve calare: ' + mul);
  assert.ok(mul >= T.upSlopeFloor - 1e-12, 'floor non rispettato: ' + mul);
  assert.ok(Math.abs(mul - expect) < 1e-9, 'formula: atteso ' + expect + ', ottenuto ' + mul);
  if (down) assert.strictEqual(slopeSpeedMul(down.x, down.z, 0.7), 1, 'in discesa mul = 1');
});

ok('stagioni: migrazione in quota (estate su, inverno giù), neve invernale abbassata', () => {
  const S = cfg.SEASONS;
  assert.strictEqual(S[0].migr, 0, 'primavera: nessuna migrazione');
  assert.ok(S[1].migr > 0, 'estate: le prede salgono in quota');
  assert.strictEqual(S[2].migr, 0, 'autunno: nessuna migrazione');
  assert.ok(S[3].migr < 0, 'inverno: le prede scendono in quota');
  assert.ok(S[3].snowLine !== undefined && S[3].snowLine < 7, 'inverno: snowLine abbassata');
});

cfg.setSeed(4242);
resetSim();
ok('spawn: nessuna cella e nessun cibo su versati ripidi (issue #8)', () => {
  const maxS = cfg.CFG.terrain.spawnSlopeMax;
  const cells = preyCells.concat(predCells, decCells, scavCells);
  for (const c of cells) {
    const s = terrain.slopeAt(c.x, c.z);
    assert.ok(s <= maxS + 1e-9, 'cella su versato (slope ' + s.toFixed(3) + ' > ' + maxS + ')');
  }
  for (const f of foodList) {
    const s = terrain.slopeAt(f.x, f.z);
    assert.ok(s <= maxS + 1e-9, 'cibo su versato (slope ' + s.toFixed(3) + ')');
  }
  assert.ok(cells.length > 300 && foodList.length > 0, 'mondo popolato: ' + cells.length + ' celle, ' + foodList.length + ' cibi');
});

ok('pickPredTarget: a parità di distanza/vizini preferisce la preda più in basso', () => {
  clearWorld();
  // predatore su un'altura + due prede alla STESSA distanza (anello r=40),
  // entrambe più in basso del predatore: il bonus quota (dh × predElev) deve
  // spezzare il pareggio a favore della più bassa (il brute in discesa).
  // Scansione robusta: la prima altura il cui anello ha dislivello >= 1.0 tra
  // il punto più basso e il più alto — indipendente dalla posizione nel flusso
  // RNG (qualsiasi cambio che consuma rng agli spawn sposta questa ricerca).
  let P = null, ring = null;
  const R = 40;
  for (let i = 0; i < 6000 && !P; i++) {
    const x = (cfg.rng() * 2 - 1) * cfg.WORLD * 0.6, z = (cfg.rng() * 2 - 1) * cfg.WORLD * 0.6;
    const h = terrain.heightAt(x, z);
    if (!(h > 8 && terrain.slopeAt(x, z) < 0.15)) continue;
    const rr = [];
    for (let a = 0; a < Math.PI * 2; a += 0.05) {
      const xx = x + Math.cos(a) * R, zz = z + Math.sin(a) * R;
      const hh = terrain.heightAt(xx, zz);
      if (hh >= cfg.WATER_Y + 0.6 && hh < h - 1) rr.push({ x: xx, z: zz, h: hh });
    }
    rr.sort((a, b) => a.h - b.h);
    if (rr.length >= 2 && rr[rr.length - 1].h - rr[0].h >= 1.0) { P = { x, z, h }; ring = rr; }
  }
  assert.ok(P, 'serve un\'altura con anello a dislivello >= 1.0');
  const lo = ring[0], hi = ring[ring.length - 1];
  const pred = new Cell(P.x, P.z, 'pred', { speed: 1, size: 1, sense: R + 20, eff: 1, hue: 340, res: 0 });
  const pLo = new Cell(lo.x, lo.z, 'prey', { speed: 1, size: 1, sense: 40, eff: 1, hue: 160, res: 0 });
  const pHi = new Cell(hi.x, hi.z, 'prey', { speed: 1, size: 1, sense: 40, eff: 1, hue: 160, res: 0 });
  pLo.nbr = 1; pHi.nbr = 1;
  assert.strictEqual(pickPredTarget(pred), pLo, 'il predatore deve preferire la preda più in basso');
  pred.destroy(); pLo.destroy(); pHi.destroy();
});

cfg.setSeed(777);
terrain.initTerrain(777);                 // il terreno segue il seed (come nell'app):
                                          // spawn e load devono condividere lo stesso mondo
resetSim();                              // mondo popolato per i test successivi (persistence)

