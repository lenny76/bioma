import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
const { createGame, startRun, pushSample, endRun } = await imp('js/scenarios.js');
/* ---------- 10. Sfida: progressione + hints (issue #16) — funzioni pure ----------
   La catena di sblocco (isUnlocked/nextScenarioId) e il motore di diagnosi
   post-run (runHints). Nessun DOM e nessun localStorage qui: la persistenza
   (bioma3d.sfida.v1) vive in sfida.js (browser), verificata dai check headless. */
console.log('scenarios.js — progressione + hints (issue #16)');
const { isUnlocked, nextScenarioId, runHints } =
  await import(pathToFileURL(path.join(root, 'js/scenarios.js')).href);

ok('sfida16: sblocco progressivo — Prativa sempre, il resto col gate superato', () => {
  assert.strictEqual(isUnlocked('prativa', []), true);
  assert.strictEqual(isUnlocked('bosco', []), false);
  assert.strictEqual(isUnlocked('bosco', ['prativa']), true);
  assert.strictEqual(isUnlocked('tempesta', ['prativa']), false);
  assert.strictEqual(isUnlocked('tempesta', ['prativa', 'bosco']), true);
  assert.strictEqual(isUnlocked('bosco', 'prativa'), false, 'passed non-array: bloccato');
  assert.strictEqual(isUnlocked('sconosciuto', ['prativa', 'bosco', 'tempesta']), false);
  assert.strictEqual(nextScenarioId('prativa'), 'bosco');
  assert.strictEqual(nextScenarioId('bosco'), 'tempesta');
  assert.strictEqual(nextScenarioId('tempesta'), null, 'ultimo scenario: niente successivo');
  assert.strictEqual(nextScenarioId('niente'), null);
});

// Helper: game 'ended' con campioni sintetici (score via endRun reale).
const mkGame16 = (id, samples) => {
  const g = createGame(id);
  startRun(g);
  for (const s of samples) pushSample(g, s);
  endRun(g);
  return g;
};

ok('sfida16: hint — gate fallito (prede finite) -> advice agganciato ai knob', () => {
  const samples = [];
  for (let t = 0; t <= 20; t++) samples.push({ t, prey: t < 10 ? 30 : 0, pred: 5, dec: 0, scav: 0, starved: 0, thirsty: 0 });
  const g = mkGame16('prativa', samples);
  assert.strictEqual(g.score.vivo, false);
  const hints = runHints(g);
  assert.ok(hints.length >= 1 && hints.length <= 4, JSON.stringify(hints));
  assert.ok(hints.some(h => h.includes('prede') && (h.includes('food') || h.includes('pred0'))), JSON.stringify(hints));
});

ok('sfida16: hint — overshoot cronico (prede inchiodate al cap) -> advice sul cap', () => {
  const samples = [];
  for (let t = 0; t < 30; t++) samples.push({ t, prey: 1990, pred: 150, dec: 40, scav: 20, starved: t * 5, thirsty: 0 });
  const g = mkGame16('bosco', samples);   // capPrey default 2000: 1990 >= 1960 = pinning
  assert.strictEqual(g.score.vivo, true);
  const hints = runHints(g);
  assert.ok(hints.some(h => h.includes('cap')), JSON.stringify(hints));
});

ok('sfida16: hint — fame cronica (benessere basso) -> advice su food', () => {
  const samples = [];
  for (let t = 0; t <= 60; t++) samples.push({ t, prey: 400, pred: 10, dec: 0, scav: 0, starved: t * 20, thirsty: 0 });
  const g = mkGame16('prativa', samples);
  assert.ok(g.score.harmony.benessere < 50, 'benessere ' + g.score.harmony.benessere);
  const hints = runHints(g);
  assert.ok(hints.some(h => h.includes('fame') && h.includes('food')), JSON.stringify(hints));
});

ok('sfida16: hint — run da manuale -> lode (unica advice)', () => {
  const samples = [];
  for (let t = 0; t <= 40; t++) samples.push({ t, prey: 200 + (t % 3), pred: 8, dec: 0, scav: 0, starved: 0, thirsty: 0 });
  const g = mkGame16('prativa', samples);
  assert.strictEqual(g.score.vivo, true);
  assert.ok(g.score.harmony.totale >= 70, 'totale ' + g.score.harmony.totale);
  const hints = runHints(g);
  assert.strictEqual(hints.length, 1, JSON.stringify(hints));
  assert.ok(hints[0].includes('manuale'), hints[0]);
});

ok('sfida16: hint — advice solo su knob che esistono (scenario senza food -> niente 🌱)', () => {
  // Scenario sintetico con UN solo tarabile (pred0): l'advice non può citare food.
  const g = {
    phase: 'ended',
    scenario: { id: 'prativa', name: 'X', specie: ['prey', 'pred'], seed: 1, durata: 10,
      tarabili: { pred0: { min: 8, max: 30, def: 16, step: 1 } },
      modificatori: { fuoco: 0, epidemia: 0, siccita: 0 } },
    calibration: { pred0: 16 },
    samples: [],
    score: { vivo: false, motivo: 'prede sotto 10', harmony: { totale: 0, stabilita: 0, rete: 0, equilibrio: 0, benessere: 0 } },
  };
  for (let t = 0; t <= 10; t++) g.samples.push({ t, prey: t < 5 ? 20 : 0, pred: 2, dec: 0, scav: 0, starved: 0, thirsty: 0 });
  const hints = runHints(g);
  assert.ok(hints.length >= 1, JSON.stringify(hints));
  assert.ok(!hints.some(h => h.includes('🌱')), 'niente advice 🌱 senza knob food: ' + JSON.stringify(hints));
});

ok('sfida16: hint — max 4 (priorità: gate per primo) + purezza/determinismo', () => {
  // Run patologica: tutto accende le regole (crollo prede + fame + oscillazioni + estinzioni)
  const samples = [];
  for (let t = 0; t <= 40; t++) {
    samples.push({ t, prey: t % 2 ? 0 : 500, pred: t % 3 ? 0 : 12, dec: 0, scav: 0, starved: t * 30, thirsty: t * 10 });
  }
  const g = mkGame16('tempesta', samples);
  const before = JSON.stringify(g.samples);
  const a = runHints(g), b = runHints(g);
  assert.deepStrictEqual(a, b, 'deterministico');
  assert.strictEqual(JSON.stringify(g.samples), before, 'campioni non modificati');
  assert.ok(a.length >= 1 && a.length <= 4, 'max 4 hint: ' + a.length);
  assert.ok(a[0].includes('prede'), 'gate per primo: ' + a[0]);
});

ok('sfida16: hint — senza campioni/score -> advice singola, mai crash', () => {
  const g = createGame('prativa');
  startRun(g);
  endRun(g);                               // storico vuoto: vivo false 'storico vuoto'
  assert.deepStrictEqual(runHints(g), ['Run senza campioni: la simulazione non è corsa (in pausa il timer si ferma).']);
  assert.deepStrictEqual(runHints(null), []);
  assert.deepStrictEqual(runHints({}), []);
});

