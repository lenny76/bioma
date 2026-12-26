import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- 4h. feedback ecosistema (campo di vitalità: pascolo ↔ cibo ↔ cronaca) ---------- */
console.log('feedback ecosistema');
cfg.setSeed(777);
resetSim();                              // mondo pulito: il campo v riparte dalla base

// cella "ricca": base massima del campo (prato fitto) — la usano i test di
// pascolo/soglia. Ri-centrata sulla cella del campo (passo = 2·ext/N) così i
// test con prede stazionarie restano dentro la cella stessa.
let richX = 0, richZ = 0, richB = 0;
{
  const ext = veg.FIELD_EXT;
  for (let x = -ext; x <= ext; x += 37) for (let z = -ext; z <= ext; z += 37) {
    const b = veg.vegBaseAt(x, z);
    if (b > richB) { richB = b; richX = x; richZ = z; }
  }
  const i = veg.vegIndex(richX, richZ);
  const step = 2 * ext / veg.VEG_FIELD_N;
  richX = -ext + (i % veg.VEG_FIELD_N + 0.5) * step;
  richZ = -ext + (((i / veg.VEG_FIELD_N) | 0) + 0.5) * step;
}

ok('eco: il campo di vitalità parte dalla densità base del seed', () => {
  const ext = veg.FIELD_EXT;
  let n = 0, above = 0;
  for (let x = -ext; x <= ext; x += 53) for (let z = -ext; z <= ext; z += 53) {
    const b = veg.vegBaseAt(x, z), v = veg.vegVAt(x, z);
    assert.ok(b >= 0 && b <= 1, 'base fuori [0,1]: ' + b);
    assert.strictEqual(v, b, 'v deve partire da base');
    if (b > 0) above++;
    n++;
  }
  assert.ok(above > n * 0.05, 'zone vegetate presenti nel campo: ' + above + '/' + n);
});

ok('eco: il pascolo abassa v e marca l\'attraversamento della soglia (una tantum)', () => {
  assert.ok(richB >= cfg.CFG.eco.overgrazedAt, 'cella ricca presente (base max ' + richB.toFixed(2) + ')');
  assert.strictEqual(veg.drainOvergraze(), false, 'nessun attraversamento pendente');
  veg.grazeVeg(richX, richZ, richB);              // v: base -> 0, sotto soglia
  assert.ok(veg.vegVAt(richX, richZ) < cfg.CFG.eco.overgrazedAt, 'v scende sotto la soglia');
  assert.strictEqual(veg.drainOvergraze(), true, 'attraversamento marcato');
  assert.strictEqual(veg.drainOvergraze(), false, 'il flag si consuma (una tantum)');
  veg.grazeVeg(richX, richZ, 5);                  // pascolo oltre il minimo
  assert.strictEqual(veg.vegVAt(richX, richZ), 0, 'v clampato a 0');
});

ok('eco: la rigenerazione riporta v verso la base (monotona, mai oltre)', () => {
  for (let i = 0; i < 600; i++) veg.updateVegField(1 / 30);        // ~20s di tempo
  const v1 = veg.vegVAt(richX, richZ);
  assert.ok(v1 > 0, 'v risale da 0: ' + v1.toFixed(3));
  assert.ok(v1 <= richB + 1e-6, 'v non supera la base: ' + v1 + ' > ' + richB);
  let prev = v1;
  for (let i = 0; i < 30; i++) {
    veg.updateVegField(1 / 30);
    const v = veg.vegVAt(richX, richZ);
    assert.ok(v >= prev - 1e-9, 'rigenerazione non monotona');
    prev = v;
  }
});

ok('eco: resetVegField ripristina la base ovunque (campo effimero, non persistito)', () => {
  veg.resetVegField();
  const ext = veg.FIELD_EXT;
  let checked = 0;
  for (let x = -ext; x <= ext; x += 97) for (let z = -ext; z <= ext; z += 97) {
    assert.strictEqual(veg.vegVAt(x, z), veg.vegBaseAt(x, z), 'v ≠ base dopo il reset');
    checked++;
  }
  assert.ok(checked > 100, 'campo campionato: ' + checked);
});

ok('eco: il tick delle prede pascola il campo (prede stazionarie su cella ricca)', () => {
  clearWorld();
  // 25 prede a velocità 0 su un anello di raggio 2 attorno alla cella ricca:
  // pascolano la stessa cella a ogni tick (velocità 0 = nessuno spostamento;
  // la separazione del branco è NaN-safe per d > 0.01). 25 × 0.05/s × 2s =
  // 2.5 unità di pascolo >> base: la cella si deve rade fino a 0 (clamp).
  for (let i = 0; i < 25; i++) {
    const a = i / 25 * Math.PI * 2;
    preyCells.push(new Cell(richX + Math.cos(a) * 2, richZ + Math.sin(a) * 2, 'prey', { speed: 0 }));
  }
  const dt = 1 / 30;
  for (let t = 0; t < 60; t++) { gridPrey.rebuild(preyCells); for (const c of preyCells) c.tick(dt); }
  const v = veg.vegVAt(richX, richZ);
  assert.ok(v < richB - 0.25, `pascolo sotto il branco: v ${richB.toFixed(2)} -> ${v.toFixed(2)}`);
  assert.ok(v <= 0.05, 'pascolo intensivo azzera la cella (clamp): ' + v);
  preyCells.length = 0;
});

ok('eco: la cronaca registra l\'overgrazing (🐾) con cooldown anti-spam', () => {
  veg.resetVegField();
  chron.chronReset();
  // attraversamento in discesa: v base -> 0.1 (sotto soglia) -> voce 🐾 al sim()
  veg.grazeVeg(richX, richZ, veg.vegVAt(richX, richZ) - 0.1);
  sim(1 / 30);
  let paws = chron.chronAll().filter(e => e.icon === '🐾');
  assert.strictEqual(paws.length, 1, 'voce 🐾 dopo l\'attraversamento');
  assert.ok(!paws[0].major, '🐾 non è major (nessun toast: è un trend)');
  // secondo attraversamento entro il cooldown: nessun doppione
  veg.grazeVeg(richX, richZ, -2);                 // v sopra soglia di nuovo
  sim(1 / 30);
  veg.grazeVeg(richX, richZ, veg.vegVAt(richX, richZ) - 0.1);
  sim(1 / 30);
  paws = chron.chronAll().filter(e => e.icon === '🐾');
  assert.strictEqual(paws.length, 1, 'cooldown: nessun doppione 🐾 entro ' + cfg.CFG.eco.chronCooldown + 's');
});

ok('eco: il bias vegFood entra nel score di spawn (Δ = vegFood × v, stesso punto)', () => {
  veg.resetVegField();
  const b = veg.vegBaseAt(richX, richZ);
  assert.ok(b >= 0.3, 'cella ricca per il test del bias: ' + b.toFixed(2));
  const s1 = foodSpotInfo(richX, richZ);          // v = base
  veg.grazeVeg(richX, richZ, b);                  // v -> 0 (stesso punto: umidità e cibo invariati)
  const s2 = foodSpotInfo(richX, richZ);
  const dScore = s2.score - s1.score;
  assert.ok(Math.abs(dScore - cfg.CFG.eco.vegFood * b) < 1e-6,
    `Δ score = vegFood×v: atteso ${(cfg.CFG.eco.vegFood * b).toFixed(4)}, reale ${dScore.toFixed(4)}`);
  assert.ok(s1.score < s2.score, 'il punto vitalizzato ha score più basso (preferito)');
  veg.resetVegField();
});

ok('eco: il cibo si deposita dove la vegetazione è viva (ovest steriato -> spawn a est)', () => {
  veg.resetVegField();
  const ext = veg.FIELD_EXT;
  // steriliazione totale dell'emisfero ovest (pascolo intensivo simulato):
  // il bias vegFood sposta gli spawn verso est. Gli ovest residui sono i call
  // di fallback (40 prove senza gap verdi) dove l'umidità domina legittimamente
  // il termine vegetale: soglia 0.7 (misurato ~84% con seed fisso).
  for (let x = -ext; x < 0; x += 12) for (let z = -ext; z <= ext; z += 12) veg.grazeVeg(x, z, 5);
  cfg.setSeed(999);
  let east = 0;
  const N = 80;
  for (let i = 0; i < N; i++) { if (spawnFoodOnLand().x > 0) east++; }
  assert.ok(east >= N * 0.7, `spawn a est con ovest sterile: ${east}/${N}`);
  veg.resetVegField();
});

