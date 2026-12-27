import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- 4c. issue #7 — evolve.js (dashboard evolativa, funzioni pure) ---------- */
console.log('evolve.js (dashboard evolutiva)');
const { EVOLVE_SPECIES, EVOLVE_TRAITS, traitRange, quantile, histogram, traitStats,
        sampleEvolution, newEvolveHistory, trackSample, resetEvolution, traitTrend } =
  await import(pathToFileURL(path.join(root, 'js/evolve.js')).href);
ok('evolve: quantile R-7 (vuoto / singolo / interpolato)', () => {
  assert.ok(Number.isNaN(quantile([], 0.5)), 'vuoto -> NaN');
  assert.strictEqual(quantile([7], 0.5), 7, 'singolo -> il valore stesso');
  const s = [1, 2, 3, 4];
  assert.strictEqual(quantile(s, 0.25), 1.75);
  assert.strictEqual(quantile(s, 0.5), 2.5);
  assert.strictEqual(quantile(s, 0.75), 3.25);
  assert.strictEqual(quantile(s, 0), 1);
  assert.strictEqual(quantile(s, 1), 4);
});
ok('evolve: histogram (somma, fuori range clampati, range degenere)', () => {
  const h = histogram([0, 0.5, 1, 2, 3.9, -5, 10], 0, 1, 2);   // bin [0,0.5) e [0.5,1)
  assert.strictEqual(h.reduce((a, b) => a + b, 0), 7, 'tutti i valori contati (clamp ai bin estremi)');
  assert.deepStrictEqual(h, [2, 5]);
  assert.deepStrictEqual(histogram([1, 2], 1, 1, 4), [0, 0, 0, 0], 'range degenere -> zero');
  assert.strictEqual(histogram([NaN, undefined, 1], 0, 2, 2).reduce((a, b) => a + b, 0), 1, 'non finiti saltati');
});
ok('evolve: traitStats (n / quantili / media, vuoto -> null)', () => {
  assert.strictEqual(traitStats([], 'speed'), null);
  const st = traitStats([10, 20, 30, 40].map(v => ({ t: { speed: v } })), 'speed');
  assert.strictEqual(st.n, 4);
  assert.strictEqual(st.p25, 17.5);
  assert.strictEqual(st.p50, 25);
  assert.strictEqual(st.p75, 32.5);
  assert.strictEqual(st.mean, 25);
  const mixed = [{ t: { speed: 5 } }, { t: { speed: NaN } }, {}, null];
  assert.strictEqual(traitStats(mixed, 'speed').n, 1, 'trait non finiti/assenti filtrati');
});
ok('evolve: sampleEvolution copre 4 specie × 10 tratti', () => {
  const s = sampleEvolution({ prey: [{ t: { speed: 30 } }], pred: [], dec: [], scav: [] });
  for (const sp of EVOLVE_SPECIES) {
    assert.ok(s[sp.key], 'specie mancante: ' + sp.key);
    for (const tr of EVOLVE_TRAITS) assert.ok(tr.key in s[sp.key], 'tratto mancante: ' + tr.key);
  }
  assert.strictEqual(s.prey.speed.n, 1);
  assert.strictEqual(s.pred.speed, null, 'popolazione vuota -> null');
});
ok('evolve: trackSample — ring cap + reset su seed/tempo', () => {
  const h = newEvolveHistory(3);
  for (let i = 0; i < 5; i++) trackSample(h, 10 + i, 7, {});
  assert.strictEqual(h.list.length, 3, 'ring cap');
  assert.strictEqual(h.list[0].t, 12, 'le voci più vecchie cadono');
  trackSample(h, 20, 8, {});                       // seed diverso -> reset
  assert.strictEqual(h.list.length, 1, 'cambio seed azzerà lo storico');
  trackSample(h, 5, 8, {});                        // tempo che torna indietro (↺ Reset) -> reset
  assert.strictEqual(h.list.length, 1, 'rewind temporale azzerà lo storico');
  trackSample(h, 6, 8, {});                        // stesso seed, tempo avanti -> niente reset
  assert.strictEqual(h.list.length, 2);
});
ok('evolve: resetEvolution azzera lo storico', () => {
  const h = newEvolveHistory();
  trackSample(h, 1, 1, {});
  resetEvolution(h);
  assert.strictEqual(h.list.length, 0);
  assert.strictEqual(h.seed, null);
});
ok('evolve: traitTrend — Δp50 finestra (saltando i null, <2 dati -> null)', () => {
  const h = newEvolveHistory();
  assert.strictEqual(traitTrend(h, 'prey', 'speed'), null);
  const samp = p50 => ({ prey: { speed: { p50 } }, pred: {}, dec: {}, scav: {} });
  trackSample(h, 1, 1, samp(0.10));
  trackSample(h, 2, 1, samp(0.13));
  const tr = traitTrend(h, 'prey', 'speed');
  assert.strictEqual(tr.first, 0.10);
  assert.strictEqual(tr.last, 0.13);
  assert.ok(Math.abs(tr.delta - 0.03) < 1e-12, 'delta = ultimo − primo: ' + tr.delta);
  assert.strictEqual(tr.n, 2);
  assert.strictEqual(tr.t0, 1);
  assert.strictEqual(tr.t1, 2);
  h.list[0].sample.prey.speed = null;              // tratto assente a un estremo
  assert.strictEqual(traitTrend(h, 'prey', 'speed'), null);
  h.list[0].sample.prey.speed = { p50: 0.10 };     // buca al centro della finestra
  trackSample(h, 3, 1, { prey: { speed: null }, pred: {}, dec: {}, scav: {} });
  trackSample(h, 4, 1, samp(0.20));
  const tr2 = traitTrend(h, 'prey', 'speed');
  assert.strictEqual(tr2.first, 0.10, 'primo campione CON dati (null saltati)');
  assert.strictEqual(tr2.last, 0.20, 'ultimo campione CON dati');
  assert.strictEqual(tr2.n, 3, 'n = campioni con dati');
  assert.strictEqual(tr2.t0, 1);
  assert.strictEqual(tr2.t1, 4);
});
ok('evolve: traitRange specchia i clamp CFG (e restituisce copie)', () => {
  assert.deepStrictEqual(traitRange('prey', 'speed'), cfg.CFG.clamp.speed.other);
  assert.deepStrictEqual(traitRange('dec', 'speed'), cfg.CFG.clamp.speed.dec);
  assert.deepStrictEqual(traitRange('scav', 'sense'), cfg.CFG.clamp.senseScav);
  assert.deepStrictEqual(traitRange('prey', 'sense'), cfg.CFG.clamp.sense);
  assert.deepStrictEqual(traitRange('pred', 'size'), cfg.CFG.clamp.size);
  assert.deepStrictEqual(traitRange('dec', 'eff'), cfg.CFG.clamp.eff);
  assert.deepStrictEqual(traitRange('scav', 'res'), cfg.CFG.clamp.res);
  assert.deepStrictEqual(traitRange('prey', 'maxAge'), cfg.CFG.clamp.maxAge);   // #10
  const r = traitRange('prey', 'speed');
  r[0] = -999;
  assert.notStrictEqual(cfg.CFG.clamp.speed.other[0], -999, 'traitRange deve restituire una copia');
});

ok('MAJOR-1: a cap l\'accumulatore cibo non cresce (niente burst al rilascio)', () => {
  resetSim();
  cfg.setSeed(99);
  terrain.initTerrain(99);               // mondo nuovo per il seed (come host.js su 'seed')
  for (let i = 0; i < 10; i++) spawnFoodIfNeeded(10);       // saturazione prolungata a cap
  assert.strictEqual(foodList.length, cfg.CFG.maxFood, 'cap non raggiunto');
  for (let i = 0; i < 5; i++) foodList.pop().destroy();     // 5 posti liberi
  spawnFoodIfNeeded(0.001);                                 // tick brevissimo: col bug spawnerebbe ~5+
  const grew = foodList.length - (cfg.CFG.maxFood - 5);
  assert.ok(grew <= 2, 'burst di ' + grew + ' food in un tick (accumulatore non clampato)');
});

