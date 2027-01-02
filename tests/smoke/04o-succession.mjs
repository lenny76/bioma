import { ok } from './harness.mjs';
import { assert, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, veg, resetSim } = model;
/* ---------- 4o. successione vegetale: fertilità del suolo, ombreggiamento,
   erosione da pascolo/siccità, carcasse, reset ---------- */
console.log('successione vegetale (fertilità del suolo e competizione)');

// ripristina il mondo dei test (seed 777, come atteso dalle sezioni successive)
cfg.setSeed(777); terrain.initTerrain(777); resetSim();
ST.storm = null; ST.rainMem = 0; ST.droughtMem = 0; ST.wxNext = { at: ST.simT + 9999, type: 'rain', soon: true };

// cella "ricca" (base massima) con coordinate ricentrate sulla cella del campo
let richX = 0, richZ = 0, richB = 0;
{
  const ext = veg.FIELD_EXT;
  for (let x = -ext; x <= ext; x += 31) for (let z = -ext; z <= ext; z += 31) {
    const b = veg.vegBaseAt(x, z);
    if (b > richB) { richB = b; richX = x; richZ = z; }
  }
  const i = veg.vegIndex(richX, richZ);
  const step = 2 * ext / veg.VEG_FIELD_N;
  richX = -ext + (i % veg.VEG_FIELD_N + 0.5) * step;
  richZ = -ext + (((i / veg.VEG_FIELD_N) | 0) + 0.5) * step;
}

const clearClimate = () => { ST.rainMem = 0; ST.droughtMem = 0; };
const S = cfg.CFG.eco.succession;

ok('successione: fertilità iniziale uniforme a 1 e reset completo', () => {
  veg.resetVegField();
  assert.strictEqual(veg.vegSoilAt(richX, richZ), 1, 'fertilità di partenza');
  const ext = veg.FIELD_EXT;
  for (let x = -ext; x <= ext; x += 111) for (let z = -ext; z <= ext; z += 111) {
    assert.strictEqual(veg.vegSoilAt(x, z), 1, 'fertilità != 1 prima di evolvere');
  }
  clearClimate();
  for (let k = 0; k < 60; k++) veg.updateVegField(1);
  assert.ok(veg.vegSoilAt(richX, richZ) > 1, 'il suolo si arricchisce sotto copertura');
  veg.resetVegField();
  assert.strictEqual(veg.vegSoilAt(richX, richZ), 1, 'reset riporta fertilità a 1');
  assert.strictEqual(veg.vegVAt(richX, richZ), richB, 'reset riporta v a base');
});

ok('successione: sotto copertura il suolo si arricchisce e v supera base fino al tetto', () => {
  veg.resetVegField(); clearClimate();
  for (let k = 0; k < 200; k++) veg.updateVegField(1);
  const soil = veg.vegSoilAt(richX, richZ);
  const v = veg.vegVAt(richX, richZ);
  assert.ok(soil > 1 + 0.05, 'fertilità sale: ' + soil.toFixed(3));
  assert.ok(soil <= S.soilMax + 1e-6, 'fertilità entro soilMax: ' + soil);
  assert.ok(v > richB, `v supera base con suolo fertile: ${v.toFixed(3)} > ${richB.toFixed(3)}`);
  assert.ok(v <= richB * S.soilMax + S.soilMax + 1e-6, 'v coerente col tetto');
  // tetto: ulteriore tempo non supera soilMax
  for (let k = 0; k < 1000; k++) veg.updateVegField(1);
  assert.ok(veg.vegSoilAt(richX, richZ) <= S.soilMax + 1e-6, 'fertilità clampata a soilMax');
  veg.resetVegField();
});

ok('successione: pascolo intensivo e siccità impoveriscono il suolo (fino a soilMin)', () => {
  // pascolo: cella rasata -> erosione, la capacità effettiva scende sotto base
  veg.resetVegField(); clearClimate();
  veg.grazeVeg(richX, richZ, 5);
  for (let k = 0; k < 120; k++) {
    veg.grazeVeg(richX, richZ, 1);                 // suolo nudo mantenuto
    veg.updateVegField(1);
  }
  const sGrazed = veg.vegSoilAt(richX, richZ);
  assert.ok(sGrazed < 1 - 0.05, 'pascolo erode fertilità: ' + sGrazed.toFixed(3));
  const vGrazed = veg.vegVAt(richX, richZ);
  assert.ok(vGrazed < richB, 'capacità effettiva ridotta sotto pascolo');
  // siccità su suolo in copertura: anche senza pascolo la fertilità cala
  veg.resetVegField(); clearClimate();
  ST.droughtMem = 1;
  for (let k = 0; k < 100; k++) veg.updateVegField(1);
  const sDry = veg.vegSoilAt(richX, richZ);
  assert.ok(sDry < 1, 'siccità erode fertilità: ' + sDry.toFixed(3));
  // clamp inferiore
  veg.resetVegField(); clearClimate();
  ST.droughtMem = 1;
  for (let k = 0; k < 500; k++) { veg.grazeVeg(richX, richZ, 5); veg.updateVegField(1); }
  assert.ok(veg.vegSoilAt(richX, richZ) >= S.soilMin - 1e-9, 'fertilità >= soilMin');
  assert.ok(veg.vegSoilAt(richX, richZ) <= S.soilMin + 1e-6, 'fertilità al minimo dopo lungo degrado');
  clearClimate(); veg.resetVegField();
});

ok('successione: ombreggiamento dei vicini e pioggia accelerano/riducono l\'arricchimento', () => {
  const runSoil = (opts) => {
    veg.resetVegField(); clearClimate();
    ST.rainMem = opts.rain || 0;
    const sh0 = S.canopyShade;
    if (opts.shade !== undefined) S.canopyShade = opts.shade;
    for (let k = 0; k < 40; k++) veg.updateVegField(1);
    const s = veg.vegSoilAt(richX, richZ);
    S.canopyShade = sh0;
    clearClimate();
    return s;
  };
  const shaded = runSoil({});
  const unshaded = runSoil({ shade: 0 });
  assert.ok(shaded > 1 && unshaded > shaded, `ombreggiamento riduce arricchimento: ${shaded.toFixed(4)} < ${unshaded.toFixed(4)}`);
  const wet = runSoil({ rain: 1 });
  assert.ok(wet > shaded, `pioggia accelera arricchimento: ${wet.toFixed(4)} > ${shaded.toFixed(4)}`);
  veg.resetVegField();
});

ok('successione: enrichVeg (carcassa) nutre anche il suolo ed è limitato a soilMax', () => {
  veg.resetVegField(); clearClimate();
  const s0 = veg.vegSoilAt(richX, richZ);
  veg.enrichVeg(richX, richZ, cfg.CFG.eco.carcassFert);
  const s1 = veg.vegSoilAt(richX, richZ);
  assert.ok(Math.abs(s1 - (s0 + cfg.CFG.eco.carcassFert * S.carcassSoil)) < 1e-5, 'fertilità aggiunta proporzionale');
  for (let k = 0; k < 100; k++) veg.enrichVeg(richX, richZ, cfg.CFG.eco.carcassFert);
  assert.ok(veg.vegSoilAt(richX, richZ) <= S.soilMax + 1e-6, 'fertilità clampata a soilMax');
  veg.resetVegField();
});

ok('successione: updateVegField deterministico e senza consumo RNG', () => {
  const s0 = cfg.getRngState();
  veg.resetVegField(); clearClimate();
  for (let k = 0; k < 20; k++) veg.updateVegField(0.5);
  const a = veg.vegSoilAt(richX, richZ) + ':' + veg.vegVAt(richX, richZ);
  assert.strictEqual(cfg.getRngState(), s0, 'updateVegField ha consumato RNG');
  veg.resetVegField();
  for (let k = 0; k < 20; k++) veg.updateVegField(0.5);
  const b = veg.vegSoilAt(richX, richZ) + ':' + veg.vegVAt(richX, richZ);
  assert.strictEqual(a, b, 'updateVegField deterministico');
  veg.resetVegField();
});
