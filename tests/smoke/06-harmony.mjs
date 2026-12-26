import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- 6. Sfida: js/harmony.js (issue #12) ---------- */
console.log('harmony.js (motore di valutazione Sfida)');
const { evalSurvival, evalHarmony, HARMONY_SPECIES } =
  await import(pathToFileURL(path.join(root, 'js/harmony.js')).href);

// Storici sintetici deterministici (nessun RNG): popolazioni stabili, micro
// oscillazioni note — i punteggi attesi sono calcolabili a mano.
const synth = (n, fn) => { const out = []; for (let i = 0; i < n; i++) out.push(fn(i)); return out; };
const healthy = synth(60, i => ({
  t: i, prey: 800 + (i % 7) * 5, pred: 16 + (i % 3), dec: 40, scav: 20,
  starved: 0, thirsty: 0,
}));

ok('harmony: specie canoniche (ordine prey/pred/dec/scav)', () => {
  assert.deepStrictEqual(HARMONY_SPECIES, ['prey', 'pred', 'dec', 'scav']);
});
ok('harmony: survival — storico sano passa', () => {
  const r = evalSurvival(healthy);
  assert.strictEqual(r.vivo, true);
  assert.strictEqual(r.motivo, null);
});
ok('harmony: survival — prede<10 / pred=0 / scav=0 / picco<40 falliscono', () => {
  const lowPrey = healthy.map((s, i) => (i === 30 ? { ...s, prey: 9 } : s));
  const r1 = evalSurvival(lowPrey);
  assert.strictEqual(r1.vivo, false);
  assert.match(r1.motivo, /prede sotto 10/);
  const r2 = evalSurvival(healthy.map(s => ({ ...s, pred: 0 })));
  assert.strictEqual(r2.vivo, false);
  assert.strictEqual(r2.motivo, 'predatori estinti');
  assert.strictEqual(evalSurvival(healthy.map(s => ({ ...s, scav: 0 }))).motivo, 'necrofagi estinti');
  const lowPeak = synth(60, i => ({ t: i, prey: 30, pred: 5, dec: 5, scav: 5 }));
  assert.match(evalSurvival(lowPeak).motivo, /picco prede sotto 40/);
});
ok('harmony: survival — solo le specie attive (Easy: niente regola necrofagi)', () => {
  const easy = synth(60, i => ({ t: i, prey: 300 + (i % 5) * 10, pred: 12, dec: 0, scav: 0 }));
  assert.strictEqual(evalSurvival(easy, { species: ['prey', 'pred'] }).vivo, true,
    'scav=0 non conta se la specie non è attiva nello scenario');
  assert.strictEqual(evalSurvival(easy).vivo, false, 'con tutte le specie attive scav=0 fallisce');
});
ok('harmony: storico vuoto e degenerato gestito in sicurezza', () => {
  const s = evalSurvival([]);
  assert.strictEqual(s.vivo, false);
  assert.strictEqual(s.motivo, 'storico vuoto');
  assert.deepStrictEqual(evalHarmony([]), { totale: 0, stabilita: 0, rete: 0, equilibrio: 0, benessere: 0 });
  const one = evalHarmony([{ t: 0, prey: 100, pred: 5, dec: 2, scav: 1 }]);
  for (const [k, v] of Object.entries(one))
    assert.ok(Number.isFinite(v) && v >= 0 && v <= 100, `${k} fuori range: ${v}`);
});
ok('harmony: ecosistema sano → sub-metriche alte', () => {
  const h = evalHarmony(healthy);
  assert.strictEqual(h.rete, 100, 'tutte le specie vive in ogni campione');
  assert.strictEqual(h.benessere, 100, 'nessuna morte registrata');
  assert.strictEqual(h.equilibrio, 100, 'ratio 17/815 nella banda, nessun cap pinning');
  assert.ok(h.stabilita > 95, 'stabilità: ' + h.stabilita);
  assert.ok(h.totale > 95, 'totale: ' + h.totale);
});
ok('harmony: starvation churn → benessere a zero (anti cap-gaming)', () => {
  // overshoot misurato: prede inchiodate al cap + mortalità da fame alta.
  const churn = synth(60, i => ({
    t: i, prey: 2000, pred: 16, dec: 40, scav: 25,
    starved: i * 25, thirsty: i * 5,          // ~30 morti/s su ~2081 individui ≈ 0.0144/s > max
  }));
  const h = evalHarmony(churn);
  assert.strictEqual(h.benessere, 0, 'tasso di morte patologico');
  assert.ok(h.equilibrio < 70, 'cap pinning pune l\'equilibrio: ' + h.equilibrio);
  assert.ok(h.totale < evalHarmony(healthy).totale, 'il churn deve costare punteggio');
});
ok('harmony: cap pinning — anche con cap tarato dallo scenario', () => {
  const pinned = synth(60, i => ({ t: i, prey: 1200, pred: 20, dec: 40, scav: 20 }));
  const hDefault = evalHarmony(pinned);                        // cap default 2000: 1200 non pinna
  assert.strictEqual(hDefault.equilibrio, 100);
  const hTuned = evalHarmony(pinned, { capPrey: 1200 });       // cap tarato: pinning totale
  assert.ok(hTuned.equilibrio < hDefault.equilibrio - 30, 'cap tarato deve costare: ' + hTuned.equilibrio);
});
ok('harmony: benessere senza dati di morte → fallback churn prede', () => {
  const steady = synth(60, i => ({ t: i, prey: 500, pred: 10, dec: 20, scav: 10 }));
  const wild = synth(60, i => ({ t: i, prey: i % 2 ? 200 : 800, pred: 10, dec: 20, scav: 10 }));
  assert.strictEqual(evalHarmony(steady).benessere, 100, 'popolazione stabile');
  assert.ok(evalHarmony(wild).benessere < 30, 'churn 200<->800: ' + evalHarmony(wild).benessere);
});
ok('harmony: rete viva penalizza le estinzioni parziali', () => {
  const half = synth(60, i => ({ t: i, prey: 500, pred: 10, dec: i < 30 ? 20 : 0, scav: 10 }));
  const h = evalHarmony(half);
  assert.ok(h.rete > 80 && h.rete < 95, 'dec vivo metà run → ~87.5: ' + h.rete);
});
ok('harmony: scenario Easy (prey+pred) — dec/scav assenti non penalizzano', () => {
  const easy = synth(60, i => ({ t: i, prey: 400 + (i % 5) * 10, pred: 12 + (i % 3), dec: 0, scav: 0 }));
  assert.strictEqual(evalHarmony(easy, { species: ['prey', 'pred'] }).rete, 100,
    'rete solo sulle specie attive');
  assert.ok(evalHarmony(easy).rete < 60, 'con tutte le specie attive dec/scav=0 penalizzano');
});
ok('harmony: deterministico e puro (nessuna mutazione dell\'input)', () => {
  const before = JSON.stringify(healthy);
  const a = evalHarmony(healthy);
  assert.strictEqual(JSON.stringify(healthy), before, 'evalHarmony non muta i campioni');
  assert.deepStrictEqual(a, evalHarmony(healthy));
  assert.deepStrictEqual(evalSurvival(healthy), evalSurvival(healthy));
});
ok('harmony: stabilità — crollo (DD alto) azzera, oscillazione lieve ~100', () => {
  // crash stagionale/a cascata: prede 1500->300 (DD 0.8) + pred 20->4.
  const crash = synth(60, i => ({
    t: i, prey: i < 20 ? 1500 : 300, pred: i < 20 ? 20 : 4, dec: 40, scav: 20,
  }));
  assert.ok(evalHarmony(crash).stabilita < 10, 'crollo 80% + cascata pred: ' + evalHarmony(crash).stabilita);
  const mild = synth(60, i => ({ t: i, prey: 800 + (i % 5) * 10, pred: 16 + (i % 2), dec: 40, scav: 20 }));
  assert.ok(evalHarmony(mild).stabilita > 95, 'lieve oscillazione: ' + evalHarmony(mild).stabilita);
});
ok('harmony: stabilità — dec/scav bursty esclusi (gestite = prede+pred)', () => {
  // dec alterna 2<->40 (CV ~0.9, DD ~0.95): se fosse contato tra le specie
  // valutate, la stabilità scenderebbe a ~75; da specie "bursty" non conta.
  const burst = synth(60, i => ({ t: i, prey: 800, pred: 16, dec: i % 2 ? 2 : 40, scav: 10 }));
  assert.ok(evalHarmony(burst).stabilita > 95, 'burst dec non deve pesare: ' + evalHarmony(burst).stabilita);
});

