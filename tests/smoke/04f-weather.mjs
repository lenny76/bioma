import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- 4f. meteo programmato (telegraph) ---------- */
console.log('meteo programmato (telegraph)');
const WX_TYPES = Object.keys(cfg.CFG.weather.types);

ok('wx: a fine evento si estrae un nuovo calendario (tipo + istante in [gapMin, gapMax])', () => {
  chron.chronReset();
  ST.storm = { type: 'rain', t: 0, dur: 0.01, wind: 0 };
  ST.wxNext = null;
  sim(0.02);                                          // la tempesta scade -> riprogramma
  assert.strictEqual(ST.storm, null, 'evento scaduto');
  assert.ok(ST.wxNext, 'nuovo calendario dopo la fine dell\'evento');
  assert.ok(WX_TYPES.includes(ST.wxNext.type), 'tipo valido: ' + ST.wxNext.type);
  const gap = ST.wxNext.at - ST.simT;
  assert.ok(gap >= cfg.CFG.weather.gapMin - 0.001 && gap <= cfg.CFG.weather.gapMax + 0.001,
    'intervallo fuori range: ' + gap.toFixed(2));
  assert.strictEqual(ST.wxNext.soon, false, 'preannunzio ancora da venire');
});

ok('wx: l\'evento programmato parte all\'ora giusta consumando il calendario', () => {
  ST.storm = null;
  ST.wxNext = { at: ST.simT + 0.01, type: 'drought', soon: false };
  const storms0 = ST.storms;
  sim(0.02);                                          // scadenza raggiunta nel tick
  assert.ok(ST.storm && ST.storm.type === 'drought', 'evento col tipo in calendario');
  assert.strictEqual(ST.storms, storms0 + 1, 'contatore eventi');
  assert.strictEqual(ST.wxNext, null, 'calendario consumato dall\'evento');
  ST.storm.t = ST.storm.dur + 1;                      // forza la scadenza
  sim(0.01);
  assert.strictEqual(ST.storm, null);
  assert.ok(ST.wxNext && ST.wxNext.at > ST.simT, 'riprogrammazione dopo la fine');
});

ok('wx: telegraph — il preannunzio 🌘 è registrato una volta sola per evento', () => {
  chron.chronReset();
  ST.storm = null;
  ST.wxNext = { at: ST.simT + 5, type: 'storm', soon: false };   // dentro la finestra (12s)
  sim(0.01);
  let ring = chron.chronAll();
  assert.ok(ring.some(e => e.icon === '🌘' && /tempesta in arrivo/.test(e.text)),
    'preannunzio nel registro: ' + JSON.stringify(ring));
  const n1 = ring.length;
  sim(0.01); sim(0.01);
  assert.strictEqual(chron.chronAll().length, n1, 'nessun doppione del preannunzio');
  assert.strictEqual(ST.wxNext.soon, true, 'flag soon marcato');
});

ok('wx: la tempesta manuale consuma il calendario (niente doppio evento)', () => {
  ST.storm = null;
  ST.wxNext = { at: ST.simT + 30, type: 'heat', soon: false };
  startStorm();                                       // manuale: tipo estratto, calendario consumato
  assert.ok(ST.storm, 'evento attivo');
  assert.strictEqual(ST.wxNext, null, 'calendario consumato dall\'evento manuale');
});

ok('wx: compat — mondo senza calendario si riprogramma al tick successivo', () => {
  ST.storm = null;
  ST.wxNext = null;                                   // come un save vecchio
  sim(0.01);
  assert.ok(ST.wxNext && ST.wxNext.at > ST.simT, 'riprogrammazione pigra');
  assert.ok(WX_TYPES.includes(ST.wxNext.type), 'tipo valido: ' + ST.wxNext.type);
});

ok('wx: resetSim programma il primo evento (deterministico per seed)', () => {
  cfg.setSeed(777); resetSim();
  const a = ST.wxNext ? { ...ST.wxNext } : null;
  cfg.setSeed(777); resetSim();
  const b = ST.wxNext ? { ...ST.wxNext } : null;
  assert.ok(a && b, 'calendario dopo il reset');
  assert.deepStrictEqual(a, b, 'stesso seed = stesso calendario');
  assert.ok(a.at > ST.simT, 'primo evento nel futuro');
});

ok('wx: persistenza — save/load conserva il calendario; save vecchio -> null (compat)', () => {
  ST.storm = null;
  ST.wxNext = { at: ST.simT + 25, type: 'rain', soon: true };
  pers.saveState();
  const at0 = ST.wxNext.at;
  ST.wxNext = null;
  assert.strictEqual(pers.loadState(), true);
  assert.ok(ST.wxNext && ST.wxNext.type === 'rain' && ST.wxNext.at === at0 && ST.wxNext.soon === true,
    'calendario ripristinato: ' + JSON.stringify(ST.wxNext));
  // save "vecchio" (senza wxNext): compat di default -> null, si riprogramma al tick
  const raw = JSON.parse(globalThis.localStorage.getItem('bioma3d.save.v1'));
  delete raw.st.wxNext;
  globalThis.localStorage.setItem('bioma3d.save.v1', JSON.stringify(raw));
  assert.strictEqual(pers.loadState(), true);
  assert.strictEqual(ST.wxNext, null, 'save senza wxNext -> nessun calendario');
  sim(0.01);
  assert.ok(ST.wxNext && ST.wxNext.at > ST.simT, 'riprogrammazione pigra dopo il load');
});

