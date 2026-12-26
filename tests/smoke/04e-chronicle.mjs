import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- 4e. chronicle.js (cronaca del bioma) ---------- */
console.log('chronicle.js (cronaca)');

ok('chron: log/all/version — id monotoni, major flag e dirty tracking', () => {
  chron.chronReset();
  const v0 = chron.chronVersion();
  chron.chronLog('⛈️', 'voce A');
  chron.chronLog('🔥', 'voce B', true);
  const ring = chron.chronAll();
  assert.strictEqual(ring.length, 2);
  assert.ok(ring[1].id > ring[0].id, 'id monotoni');
  assert.strictEqual(ring[1].major, 1);
  assert.strictEqual(ring[0].major, 0);
  assert.ok(chron.chronVersion() > v0, 'la version deve salire a ogni log');
});

ok('chron: ring cap CHRON_CAP — le voci più vecchie vengono scartate', () => {
  chron.chronReset();
  for (let i = 0; i < chron.CHRON_CAP + 20; i++) chron.chronLog('·', 'e' + i);
  const ring = chron.chronAll();
  assert.strictEqual(ring.length, chron.CHRON_CAP);
  assert.strictEqual(ring[0].text, 'e20');
  assert.strictEqual(ring[ring.length - 1].text, 'e' + (chron.CHRON_CAP + 19));
  ring.length = 0;                                  // chronAll è una copia
  assert.strictEqual(chron.chronAll().length, chron.CHRON_CAP);
});

ok('chron: replace (client di rete) adotta l\'anello autoritativo del server', () => {
  chron.chronReplace([{ id: 7, t: 1, icon: 'x', text: 'y', major: 1 }]);
  const ring = chron.chronAll();
  assert.strictEqual(ring.length, 1);
  assert.strictEqual(ring[0].id, 7);
  assert.ok(chron.chronArrived(), 'dopo replace il client ha "visto" il payload di rete');
});

ok('chron: watch specie — estinzione (>0 -> 0, major), ritorno e nessun doppione', () => {
  chron.chronReset();
  chron.chronSpecies({ prey: 5, pred: 2, dec: 3, scav: 1 });   // prima osservazione: zitto
  assert.strictEqual(chron.chronAll().length, 0, 'la prima osservazione non è una transizione');
  chron.chronSpecies({ prey: 0, pred: 2, dec: 3, scav: 1 });
  let ring = chron.chronAll();
  assert.strictEqual(ring.length, 1);
  assert.strictEqual(ring[0].icon, '☠️');
  assert.strictEqual(ring[0].major, 1);
  assert.ok(/prede/.test(ring[0].text));
  chron.chronSpecies({ prey: 2, pred: 0, dec: 0, scav: 0 });   // ritorno prede + 3 estinzioni
  ring = chron.chronAll();
  assert.strictEqual(ring.length, 5);
  assert.ok(ring.some(e => e.icon === '🌱' && e.major === 0), 'il ritorno non è un toast major');
  chron.chronSpecies({ prey: 2, pred: 0, dec: 0, scav: 0 });   // a regime: niente doppioni
  assert.strictEqual(chron.chronAll().length, 5);
});

ok('sim: cronaca meteo — inizio e fine evento viaggiano nel registro', () => {
  chron.chronReset();
  ST.storm = null;
  startStorm('rain');
  assert.strictEqual(chron.chronAll()[0].icon, '🌧️');
  ST.storm.t = ST.storm.dur + 1;                    // forza la scadenza
  sim(0.01);
  const ring = chron.chronAll();
  assert.ok(ring.some(e => e.icon === '🌤️' && /pioggia/.test(e.text)), 'fine evento registrata: ' + JSON.stringify(ring));
  assert.strictEqual(ST.storm, null);
});

ok('sim: cronaca fuoco/epidemia — start major e spegnimento del fuoco', () => {
  chron.chronReset();
  startFire();
  startOutbreak();
  let ring = chron.chronAll();
  assert.ok(ring.some(e => e.icon === '🔥' && e.major === 1), 'fuoco major');
  assert.ok(ring.some(e => e.icon === '🦠' && e.major === 1), 'focolaio major');
  ST.fire.t = ST.fire.dur + 1;                      // forza lo spegnimento
  sim(0.01);
  ring = chron.chronAll();
  assert.ok(ring.some(e => e.icon === '🌫️'), 'fine fuoco registrata');
  assert.strictEqual(ST.fire, null);
});

ok('sim: cronaca stagioni — il cambio di stagione registra l\'arrivo', () => {
  chron.chronReset();
  ST.seasonIdx = 0;
  ST.simT = cfg.SEASON_LEN - 0.01;
  updateSeason();
  assert.strictEqual(chron.chronAll().length, 0, 'stessa stagione: nessun log');
  ST.simT = cfg.SEASON_LEN + 0.01;
  updateSeason();
  const ring = chron.chronAll();
  assert.strictEqual(ring.length, 1);
  assert.strictEqual(ring[0].icon, '☀️');
  assert.ok(/Estate/.test(ring[0].text));
});

ok('sim: resetSim azzera la cronaca e registra il nuovo mondo', () => {
  resetSim();
  const ring = chron.chronAll();
  assert.strictEqual(ring.length, 1);
  assert.strictEqual(ring[0].icon, '🌍');
  assert.ok(/Nuovo mondo/.test(ring[0].text));
});

