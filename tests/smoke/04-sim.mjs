import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, infectChanceFor, sim, resetSim, updateAverages, startStorm, startFire, startOutbreak,
  updateSeason, fxQueue, veg, chron, pers, saveHandling, loadHandling, pickPredTarget,
  spawnOnLand, updateCarcasses, waterSeekDir, spawnFoodOnLand, foodSpotInfo, slopeSpeedMul } = model;
/* ---------- 4. simulazione headless (300 tick) ---------- */
console.log('simulazione headless (300 tick)');
ok('seed iniziale: popolazioni presenti', () => {
  resetSim();
  assert.ok(preyCells.length > 0 && predCells.length > 0 && decCells.length > 0 && scavCells.length > 0);
  assert.ok(foodList.length > 0);
});
ok('300 tick senza crash, popolazione > 0', () => {
  for (let i = 0; i < 300; i++) sim(1 / 30);
  const pop = preyCells.length + predCells.length + decCells.length;
  assert.ok(pop > 0, 'popolazione estinta dopo 300 tick');
  assert.ok(isFinite(ST.simT));
});
ok('griglia coerente con le prede', () => {
  gridPrey.rebuild(preyCells);
  let missing = 0;
  for (const c of preyCells) {
    let seen = false;
    gridPrey.query(c.x, c.z, 0.01, o => { if (o === c) seen = true; });
    if (!seen) missing++;
  }
  assert.strictEqual(missing, 0, missing + ' prede non raggiungibili via query');
});
ok('media tratti aggiornata (ST.avg)', () => {
  updateAverages();
  for (const k of ['preySpeed', 'preyEff', 'preySize', 'preyRes', 'predSpeed', 'predEff', 'predRes', 'decSpeed', 'scavSpeed']) {
    assert.ok(typeof ST.avg[k] === 'number' && isFinite(ST.avg[k]), 'ST.avg.' + k + ' non numerica');
  }
});

ok('necrofagi: mangiano solo carcasse FRESche (nicchia separata dai decompositori)', () => {
  clearWorld();
  ST.storm = null;                       // niente eventi meteo che alterino il decay
  const scav = new Cell(0, 0, 'scav', { speed: 0.01, size: 2, sense: 200, eff: 1, hue: 25 });
  scavCells.push(scav);
  const e0 = scav.energy;
  // carcassa FRESca (life=0) a distanza 2 (< r+1): deve essere mangiata
  const fresh = new Carcass(2, 0, 40);
  carcasses.push(fresh);
  gridCarc.rebuild(carcasses);
  scav.tick(1 / 30);
  assert.ok(fresh.eaten, 'carcassa fresca deve essere mangiata');
  assert.ok(scav.energy >= e0 + cfg.CFG.carcassEnergy * scav.t.eff - 1, 'energia deve salire col pasto');
  assert.ok(carcasses.length === 0, 'carcassa mangiata rimossa dalla lista');
  // carcassa VECCHIA (life > scavFresh): i necrofagi non la toccano (è dei decompositori)
  const e1 = scav.energy;
  const old = new Carcass(500, 0, 40);
  old.life = cfg.CFG.scavFresh + 5;
  carcasses.push(old);
  gridCarc.rebuild(carcasses);
  scav.tick(1 / 30);
  assert.ok(!old.eaten, 'carcassa vecchia non va mangiata dai necrofagi');
  assert.ok(scav.energy < e1, 'senza pasto l\'energia scende solo per decay');
  old.destroy();
  // pulizia: risemina il mondo per i test successivi
  seed();
});

ok('malattie: contagio tra prede + decorso (guarigione/morte/decay)', () => {
  clearWorld();
  ST.storm = null;                        // niente eventi meteo che alterino il decay
  const D = cfg.CFG.disease;
  const mk = (x, inf, e) => {
    const c = new Cell(x, 0, 'prey', { speed: 0.01, size: 2, sense: 200, eff: 1, hue: 160 });
    c.inf = inf; c.energy = e; preyCells.push(c); return c;
  };
  // contagio: infectChance temporaneamente 1 + dt=1 -> probabilità 1: deterministico
  const oldIC = D.infectChance;
  D.infectChance = 1;
  const sick = mk(0, 30, 140);            // infetto, energia alta (sopravvive al tick)
  const healthy = mk(6, 0, 90);           // sana, entro il senso (200) del malato
  sick.tick(1);
  assert.ok(healthy.inf > 0, 'una preda sana vicina deve infettarsi');
  D.infectChance = oldIC;
  sick.destroy(); healthy.destroy();      // via dalla griglia: niente interferenze
  // decay da infetto ~decayMul volte più veloce (celle lontane: nessun contagio,
  // e nessuna interferenza da crowding — sono isolate, gridPrey non le ravvisa).
  // La soglia deriva da decayMul così il test resta valido se il parametro viene
  // ritoccato (1.9 in origine; ora 1.4 per rendere l'epidemia sopravvivibile).
  const a = mk(1000, 0, 100), b = mk(1400, 10, 100);
  for (let i = 0; i < 10; i++) { a.tick(0.1); b.tick(0.1); }
  assert.ok((100 - b.energy) > (100 - a.energy) * (D.decayMul - 0.2), 'decay da infetto deve essere maggiore');
  // guarigione: fine infezione con energia >= recoverE -> viva e inf=0
  const rec = mk(0, 0.5, 120);
  rec.tick(0.6);
  assert.ok(!rec.dead && rec.inf === 0, 'con energia deve guarire (inf=0, viva)');
  // morte: fine infezione con energia < recoverE -> muore
  const die = mk(0, 0.5, 20);
  die.tick(0.6);
  assert.ok(die.dead, 'senza energia deve morire a fine infezione');
  // pulizia: risemina il mondo per i test successivi
  clearWorld(); seed();
});

