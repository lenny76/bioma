import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- 9. Sfida: host.js valvole — comandi 'immigrazione' + 'cibo' (issue #15) ----------
   applyCommand è lo stesso motore di solo e server (nessun fork della logica):
   le valvole sono stato di mondo (ST.immigrazione, effimero — resetSim lo
   riporta a 1) + spawn mirato di cibo vicino al branco. */
console.log('host.js — valvole Sfida (issue #15)');
const { applyCommand } = await import(pathToFileURL(path.join(root, 'js/host.js')).href);

ok('valvola immigrazione: comando setta ST.immigrazione (clamp 0..3, non-finiti ignorati)', () => {
  applyCommand({ cmd: 'immigrazione', v: 2.5 });
  assert.strictEqual(ST.immigrazione, 2.5);
  applyCommand({ cmd: 'immigrazione', v: 9 });
  assert.strictEqual(ST.immigrazione, 3, 'clamp alto');
  applyCommand({ cmd: 'immigrazione', v: -1 });
  assert.strictEqual(ST.immigrazione, 0, 'clamp basso');
  applyCommand({ cmd: 'immigrazione', v: 'x' });
  assert.strictEqual(ST.immigrazione, 0, 'valore non finito: mantiene il precedente');
  applyCommand({ cmd: 'immigrazione', v: 1 });
});
ok('valvola immigrazione: resetSim la riporta a 1 (mondo nuovo = valvola spenta)', () => {
  ST.immigrazione = 2.7;
  resetSim();
  assert.strictEqual(ST.immigrazione, 1);
});
ok('cibo d\'emergenza: cibo vicino al branco (entro il raggio di spawn)', () => {
  terrain.initTerrain(4242);               // terreno valido per la validazione terra
  resetSim();                              // mondo con prede (default 250)
  const before = foodList.length;
  applyCommand({ cmd: 'cibo', v: 40 });
  const added = foodList.length - before;
  assert.ok(added > 0 && added <= 40, 'cibo aggiunto: ' + added);
  const R2 = 10 * 10 * 2 + 0.01;           // offset ±10 su entrambi gli assi (diagonale)
  for (let i = foodList.length - added; i < foodList.length; i++) {
    const f = foodList[i];
    let near = false;
    for (const c of preyCells) {
      const dx = c.x - f.x, dz = c.z - f.z;
      if (dx * dx + dz * dz <= R2) { near = true; break; }
    }
    assert.ok(near, 'cibo d\'emergenza lontano dal branco (x=' + f.x.toFixed(1) + ')');
  }
});
ok('cibo d\'emergenza: senza prede ricade sulla terra; rispetto di CFG.maxFood', () => {
  clearWorld();                            // nessun branco: fallback spawnOnLand
  applyCommand({ cmd: 'cibo', v: 10 });
  assert.strictEqual(foodList.length, 10, 'fallback senza prede');
  while (foodList.length < cfg.CFG.maxFood - 5) foodList.push(new Food(0, 0));
  applyCommand({ cmd: 'cibo', v: 50 });
  assert.strictEqual(foodList.length, cfg.CFG.maxFood, 'la riserva piena non accetta altro');
  clearWorld(); resetSim();                // pulizia: mondo pulito per eventuali test futuri
});

