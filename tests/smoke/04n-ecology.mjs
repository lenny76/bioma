import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
import * as model from './model.mjs';
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses,
  gridPrey, gridPred, gridFood, gridCarc, Cell, Food, Carcass, seed, spawnFoodIfNeeded,
  clearWorld, sim, resetSim, startStorm, startFire, startOutbreak, fxQueue, veg, chron, pers,
  saveHandling, loadHandling, pickPredTarget, spawnOnLand, updateCarcasses } = model;
/* ---------- 4n. ecologia: stamina, tratti comportamentali, onnivoria,
   memoria climatica, eventi a catena ---------- */
console.log('ecologia: stamina, comportamento, onnivoria, clima, cascate');

ok('comportamento: tratti alla nascita nel range, specie non pertinenti a 1, compat espliciti', () => {
  cfg.setSeed(555);
  const B = cfg.CFG.behavior;
  const prey = new Cell(0, 0, 'prey');
  assert.ok(prey.t.tim >= B.range[0] && prey.t.tim <= B.range[1], 'tim prede nel range: ' + prey.t.tim);
  assert.ok(prey.t.herd >= B.range[0] && prey.t.herd <= B.range[1], 'herd prede nel range: ' + prey.t.herd);
  assert.strictEqual(prey.t.agg, 1); assert.strictEqual(prey.t.terr, 1);
  const pred = new Cell(0, 0, 'pred');
  assert.ok(pred.t.agg >= B.range[0] && pred.t.agg <= B.range[1], 'agg pred nel range: ' + pred.t.agg);
  assert.ok(pred.t.terr >= B.range[0] && pred.t.terr <= B.range[1], 'terr pred nel range: ' + pred.t.terr);
  assert.strictEqual(pred.t.tim, 1); assert.strictEqual(pred.t.herd, 1);
  const dec = new Cell(0, 0, 'dec');
  assert.strictEqual(dec.t.tim, 1); assert.strictEqual(dec.t.agg, 1);
  // tratto esplicito senza i nuovi campi (save vecchi / test): default 1
  const legacy = new Cell(0, 0, 'prey', { speed: 20, size: 2, sense: 40, eff: 1, hue: 160, res: 0 });
  assert.strictEqual(legacy.t.tim, 1); assert.strictEqual(legacy.t.herd, 1);
  assert.strictEqual(legacy.t.agg, 1); assert.strictEqual(legacy.t.terr, 1);
  const hi = new Cell(0, 0, 'pred', { speed: 20, size: 2, sense: 40, eff: 1, hue: 330, agg: 99, terr: -5 });
  assert.strictEqual(hi.t.agg, B.clamp[1]); assert.strictEqual(hi.t.terr, B.clamp[0]);
  for (const c of [prey, pred, dec, legacy, hi]) c.destroy();
});

ok('comportamento: eredit\u00e0 con mutazione + clamp alla divisione (prede e predatori)', () => {
  const B = cfg.CFG.behavior;
  clearWorld();
  const p = new Cell(0, 0, 'prey', { speed: 25, size: 2, sense: 50, eff: 1, hue: 160, res: 0, maxAge: 300, tim: 1.2, herd: 0.8 });
  p.age = p.t.maxAge * 0.5; p.energy = cfg.CFG.splitEnergy; p.divide();
  const ch = preyCells.find(c => c !== p);
  assert.ok(ch, 'figlio preda nato');
  assert.ok(ch.t.tim >= 1.2 * 0.89 && ch.t.tim <= 1.2 * 1.11, 'tim ereditata con mutazione: ' + ch.t.tim);
  assert.ok(ch.t.herd >= 0.8 * 0.89 && ch.t.herd <= 0.8 * 1.11, 'herd ereditato con mutazione: ' + ch.t.herd);
  ch.destroy(); p.destroy();
  clearWorld();
  const q = new Cell(10, 0, 'pred', { speed: 38, size: 2, sense: 50, eff: 1, hue: 330, res: 0, maxAge: 400, agg: 1.2, terr: 0.8 });
  q.age = q.t.maxAge * 0.5; q.energy = cfg.CFG.predSplitEnergy; q.divide();
  const cp = predCells.find(c => c !== q);
  assert.ok(cp, 'figlio predatore nato');
  assert.ok(cp.t.agg >= 1.2 * 0.89 && cp.t.agg <= 1.2 * 1.11, 'agg ereditata con mutazione: ' + cp.t.agg);
  assert.ok(cp.t.terr >= 0.8 * 0.89 && cp.t.terr <= 0.8 * 1.11, 'terr ereditata con mutazione: ' + cp.t.terr);
  assert.ok(cp.t.agg <= B.clamp[1] + 1e-12 && cp.t.terr >= B.clamp[0] - 1e-12, 'clamp comportamento');
  cp.destroy(); q.destroy();
  clearWorld();
});

ok('stamina: lo sprint consuma stamina ed energia, da fermi recupera', () => {
  clearWorld();
  ST.storm = null; ST.rainMem = 0; ST.droughtMem = 0; ST.seasonIdx = 0;
  const base = { speed: 28, size: 2, sense: 40, eff: 1, hue: 160, res: 0, maxAge: 999, tim: 1, herd: 1, agg: 1, terr: 1 };
  const prey = new Cell(0, 0, 'prey', base);
  const pred = new Cell(20, 0, 'pred', { ...base, hue: 330, speed: 38, sense: 60 });
  preyCells.push(prey); predCells.push(pred);
  gridPrey.rebuild(preyCells); gridPred.rebuild(predCells);
  prey.energy = 90; prey.stam = 1;
  prey.move(0.2);
  assert.ok(prey.stam < 1, 'stamina cala in fuga: ' + prey.stam);
  assert.ok(prey.energy < 90, 'energia spesa in fuga: ' + prey.energy);
  const s0 = prey.stam;
  predCells.length = 0; gridPred.rebuild([]);
  prey.move(0.5);
  assert.ok(prey.stam > s0, 'stamina recupera da ferma: ' + s0 + ' -> ' + prey.stam);
  // a stamina 0 il panico effettivo e' ridotto (minMul): velocita' minore a parita' di stato
  const run = (stam) => {
    clearWorld();
    const p = new Cell(0, 0, 'prey', { ...base });
    const q = new Cell(20, 0, 'pred', { ...base, hue: 330, speed: 38, sense: 60 });
    preyCells.push(p); predCells.push(q);
    gridPrey.rebuild(preyCells); gridPred.rebuild(predCells);
    p.stam = stam; p.energy = 90;
    cfg.CFG.headingJitter = 0;
    cfg.setSeed(9000);
    p.move(0.1);
    const d = Math.hypot(p.x - 0, p.z - 0);
    p.destroy(); q.destroy(); clearWorld();
    return d;
  };
  const jit = cfg.CFG.headingJitter;
  const dFull = run(1), dEmpty = run(0);
  cfg.CFG.headingJitter = jit;
  assert.ok(dFull > dEmpty, `stamina piena fugge piu' veloce: ${dFull.toFixed(3)} > ${dEmpty.toFixed(3)}`);
  clearWorld();
});

ok('comportamento: timidezza costa metabolismo; aggressivita\' cambia il bersaglio; territorialita\' allontana', () => {
  // costo metabolico timidezza (ratio decay esatto, tratti espliciti)
  clearWorld();
  ST.storm = null; ST.rainMem = 0; ST.droughtMem = 0; ST.seasonIdx = 0;
  const base = { speed: 0.001, size: 2, sense: 180, eff: 1, hue: 160, res: 0, maxAge: 999, herd: 1, agg: 1, terr: 1 };
  const a = new Cell(1000, 0, 'prey', { ...base, tim: 1 });
  const b = new Cell(1400, 0, 'prey', { ...base, tim: 1.3 });
  a.energy = 100; b.energy = 100; preyCells.push(a, b);
  for (let i = 0; i < 10; i++) { a.tick(0.1); b.tick(0.1); }
  const ratio = (100 - b.energy) / (100 - a.energy);
  const expect = 1 + 0.3 * cfg.CFG.behavior.timCost;
  assert.ok(Math.abs(ratio - expect) < 1e-9, `costo timidezza ${ratio} != ${expect}`);
  a.destroy(); b.destroy(); clearWorld();

  // aggressivita': agg alta attacca il centro del branco, agg bassa il margine isolato
  const preyCenter = new Cell(12, 0, 'prey', { speed: 20, size: 2, sense: 10, eff: 1, hue: 160, res: 0, tim: 1, herd: 1 });
  preyCenter.nbr = 10;
  const preyIso = new Cell(26, 0, 'prey', { speed: 20, size: 2, sense: 10, eff: 1, hue: 160, res: 0, tim: 1, herd: 1 });
  preyIso.nbr = 1;
  preyCells.push(preyCenter, preyIso);
  gridPrey.rebuild(preyCells);
  const low = new Cell(0, 0, 'pred', { speed: 38, size: 2, sense: 60, eff: 1, hue: 330, res: 0, agg: 0.7, terr: 1 });
  const high = new Cell(0, 0, 'pred', { speed: 38, size: 2, sense: 60, eff: 1, hue: 330, res: 0, agg: 1.6, terr: 1 });
  assert.strictEqual(pickPredTarget(low), preyIso, 'agg bassa: margine isolato');
  assert.strictEqual(pickPredTarget(high), preyCenter, 'agg alta: centro del branco');
  low.destroy(); high.destroy(); preyCenter.destroy(); preyIso.destroy(); clearWorld();

  // territorialita': due predatori vicini si allontanano di piu' con terr alta
  // (stessa direzione iniziale: senza repulsione restano paralleli)
  let spot = null;
  for (let x = -600; x <= 600 && !spot; x += 50) for (let z = -600; z <= 600 && !spot; z += 50) {
    if (terrain.heightAt(x, z) < cfg.WATER_Y + 3 || terrain.slopeAt(x, z) > 0.1) continue;
    let okArea = true;
    for (let dx = -20; dx <= 50 && okArea; dx += 10) for (let dz = -15; dz <= 15 && okArea; dz += 10) {
      if (terrain.heightAt(x + dx, z + dz) < cfg.WATER_Y + 1 || terrain.nearRiver(x + dx, z + dz, 3)
          || terrain.slopeAt(x + dx, z + dz) > 0.25) okArea = false;
    }
    if (okArea) spot = { x, z };
  }
  assert.ok(spot, 'area aperta per il test territorialita\'');
  const runT = (terr) => {
    clearWorld(); cfg.setSeed(700);
    const p1 = new Cell(spot.x, spot.z - 4, 'pred', { speed: 38, size: 2, sense: 90, eff: 1, hue: 330, res: 0, agg: 1, terr });
    const p2 = new Cell(spot.x, spot.z + 4, 'pred', { speed: 38, size: 2, sense: 90, eff: 1, hue: 330, res: 0, agg: 1, terr });
    const bait = new Cell(spot.x + 80, spot.z, 'prey', { speed: 0.001, size: 2, sense: 0.001, eff: 1, hue: 160, res: 0, tim: 1, herd: 1 });
    p1.heading = 0; p2.heading = 0;           // stessa direzione (+x)
    predCells.push(p1, p2); preyCells.push(bait);
    for (let i = 0; i < 30; i++) {
      gridPred.rebuild(predCells); gridPrey.rebuild(preyCells);
      for (const c of predCells) c.move(1 / 30);
    }
    const d = Math.abs(p1.z - p2.z);
    p1.destroy(); p2.destroy(); bait.destroy(); clearWorld();
    return d;
  };
  const dLow = runT(0.4), dHigh = runT(1.6);
  assert.ok(dHigh > dLow + 0.05, `terr alta allontana di piu': ${dHigh.toFixed(3)} vs ${dLow.toFixed(3)}`);
  clearWorld();
});

ok('onnivoria: necrofagi mangiano cibo solo se affamati; scelgono la carcassa piu\' fresca', () => {
  clearWorld(); ST.storm = null; ST.rainMem = 0; ST.droughtMem = 0; ST.seasonIdx = 0;
  const s = spawnOnLand();
  const base = { speed: 0.001, size: 1.4, sense: 90, eff: 1, hue: 25, res: 0, maxAge: 999, tim: 1, herd: 1, agg: 1, terr: 1 };
  // affamato: mangia cibo vegetale
  const hung = new Cell(s.x, s.z, 'scav', base);
  hung.energy = cfg.CFG.omnivore.scavFoodBelow - 10;
  const f = new Food(s.x, s.z);
  foodList.push(f); gridFood.rebuild(foodList);
  const e0 = hung.energy;
  hung.tick(0.01);
  assert.strictEqual(foodList.length, 0, 'cibo mangiato dal necrofago affamato');
  assert.ok(hung.energy > e0, 'energia sale col cibo');
  hung.destroy();
  // sazio: ignora il cibo
  const full = new Cell(s.x, s.z, 'scav', base);
  full.energy = 120;
  const f2 = new Food(s.x, s.z);
  foodList.push(f2); gridFood.rebuild(foodList);
  full.tick(0.01);
  assert.strictEqual(foodList.length, 1, 'necrofago sazio ignora il cibo');
  full.destroy(); f2.destroy(); foodList.length = 0; gridFood.rebuild([]);
  // freschezza: preferisce la carcassa piu' fresca anche se piu' lontana
  const sc = new Cell(s.x, s.z, 'scav', base);
  sc.energy = 120; scavCells.push(sc);
  const oldK = new Carcass(s.x + 1.0, s.z, 40); oldK.life = 7;
  const freshK = new Carcass(s.x + 2.5, s.z, 40); freshK.life = 1;
  carcasses.push(oldK, freshK); gridCarc.rebuild(carcasses);
  sc.tick(0.01);
  assert.ok(freshK.eaten && !carcasses.includes(freshK), 'carcassa fresca scelta e consumata');
  assert.ok(!oldK.eaten && carcasses.includes(oldK), 'carcassa vecchia lasciata');
  sc.destroy(); oldK.destroy(); clearWorld();
});

ok('onnivoria: predatore affamato rosicchia una carcassa (resa ridotta), sazio no', () => {
  clearWorld(); ST.storm = null; ST.rainMem = 0; ST.droughtMem = 0; ST.seasonIdx = 0;
  const s = spawnOnLand();
  const base = { speed: 0.001, size: 2, sense: 40, eff: 1, hue: 330, res: 0, maxAge: 999, tim: 1, herd: 1, agg: 1, terr: 1 };
  const hungry = new Cell(s.x, s.z, 'pred', base);
  hungry.energy = cfg.CFG.lowEnergySpeed - 15;
  predCells.push(hungry);
  const k = new Carcass(s.x, s.z, 40); carcasses.push(k); gridCarc.rebuild(carcasses);
  const e0 = hungry.energy;
  hungry.tick(0.01);
  assert.ok(k.eaten && carcasses.length === 0, 'carcassa consumata dal predatore affamato');
  assert.ok(hungry.energy > e0, 'energia recuperata dalla carcassa');
  hungry.destroy();
  const full = new Cell(s.x, s.z, 'pred', base);
  full.energy = 120; predCells.push(full);
  const k2 = new Carcass(s.x, s.z, 40); carcasses.push(k2); gridCarc.rebuild(carcasses);
  full.tick(0.01);
  assert.ok(!k2.eaten && carcasses.includes(k2), 'predatore sazio non tocca la carcassa');
  full.destroy(); k2.destroy(); clearWorld();
});

ok('clima: pioggia accumula umidita\', siccita\' aridita\', poi decadono; vegetazione cresce/appassisce', () => {
  cfg.setSeed(4242); terrain.initTerrain(4242); resetSim();
  ST.rainMem = 0; ST.droughtMem = 0; ST.fire = null;
  ST.wxNext = { at: ST.simT + 9999, type: 'rain', soon: true };
  ST.storm = { type: 'rain', t: 0, dur: 100, wind: 0 };
  for (let i = 0; i < 10; i++) sim(0.5);
  const r1 = ST.rainMem;
  assert.ok(r1 > 0.05, 'pioggia accumula rainMem: ' + r1);
  ST.storm = null; ST.wxNext = { at: ST.simT + 9999, type: 'rain', soon: true };
  for (let i = 0; i < 10; i++) sim(1);
  assert.ok(ST.rainMem < r1 && ST.rainMem > 0, `rainMem decade lentamente: ${r1} -> ${ST.rainMem}`);
  // siccita': droughtMem sale e rainMem cala
  ST.storm = { type: 'drought', t: 0, dur: 100, wind: 0 };
  for (let i = 0; i < 10; i++) sim(0.5);
  assert.ok(ST.droughtMem > 0.05, 'siccita\' accumula droughtMem: ' + ST.droughtMem);
  assert.ok(ST.rainMem < r1, 'siccita\' riduce rainMem');
  ST.storm = null; ST.wxNext = { at: ST.simT + 9999, type: 'rain', soon: true };
  // vegetazione: pioggia extra fa crescere v oltre base, siccita' la riduce
  let bx = 0, bz = 0, bbase = 0;
  const ext = veg.FIELD_EXT;
  for (let x = -ext; x <= ext; x += 41) for (let z = -ext; z <= ext; z += 41) {
    const b = veg.vegBaseAt(x, z);
    if (b > bbase) { bbase = b; bx = x; bz = z; }
  }
  assert.ok(bbase > 0.3, 'cella vegetata trovata: ' + bbase);
  veg.resetVegField();
  ST.rainMem = 1; ST.droughtMem = 0;
  veg.updateVegField(20);
  const vWet = veg.vegVAt(bx, bz);
  assert.ok(vWet > bbase, `pioggia fa crescere v: ${bbase.toFixed(2)} -> ${vWet.toFixed(2)}`);
  veg.resetVegField();
  ST.rainMem = 0; ST.droughtMem = 1;
  veg.updateVegField(20);
  const vDry = veg.vegVAt(bx, bz);
  assert.ok(vDry < bbase - 0.05, `siccita' riduce v: ${bbase.toFixed(2)} -> ${vDry.toFixed(2)}`);
  ST.rainMem = 0; ST.droughtMem = 0; veg.resetVegField();
  resetSim();
});

ok('clima: spawn cibo accelerato da rainMem e ridotto da droughtMem', () => {
  cfg.setSeed(4242); terrain.initTerrain(4242);
  resetSim();
  ST.rainMem = 0; ST.droughtMem = 0;
  const n0 = foodList.length;
  spawnFoodIfNeeded(1);
  const dNeutral = foodList.length - n0;
  resetSim();
  ST.rainMem = 0.9; ST.droughtMem = 0;
  const n1 = foodList.length;
  spawnFoodIfNeeded(1);
  const dWet = foodList.length - n1;
  resetSim();
  ST.rainMem = 0; ST.droughtMem = 0.9;
  const n2 = foodList.length;
  spawnFoodIfNeeded(1);
  const dDry = foodList.length - n2;
  assert.ok(dWet > dNeutral && dDry < dNeutral, `spawn cibo: secco ${dDry} < neutro ${dNeutral} < bagnato ${dWet}`);
  resetSim();
});

ok('clima + stamina + comportamento: round-trip di persistenza (compat campi mancanti)', () => {
  clearWorld();
  cfg.setSeed(777); terrain.initTerrain(777); resetSim(); clearWorld();
  const c = new Cell(0, 0, 'prey', { speed: 25, size: 2, sense: 50, eff: 1, hue: 160, res: 0.3, maxAge: 300, tim: 1.25, herd: 0.75, agg: 1, terr: 1 });
  c.stam = 0.42;
  preyCells.push(c);
  ST.rainMem = 0.37; ST.droughtMem = 0.12;
  saveHandling();
  ST.rainMem = 0; ST.droughtMem = 0; preyCells.length = 0;
  assert.strictEqual(loadHandling(), true);
  assert.ok(Math.abs(ST.rainMem - 0.37) < 1e-12 && Math.abs(ST.droughtMem - 0.12) < 1e-12, 'memoria climatica ripristinata');
  assert.ok(preyCells.length === 1 && Math.abs(preyCells[0].stam - 0.42) < 1e-12, 'stamina ripristinata');
  assert.ok(Math.abs(preyCells[0].t.tim - 1.25) < 1e-12 && Math.abs(preyCells[0].t.herd - 0.75) < 1e-12, 'tratti comportamentali ripristinati');
  // save vecchio senza rainMem/droughtMem/st/tim: default 0 / 0 / 1 / 1
  const raw = JSON.parse(globalThis.localStorage.getItem('bioma3d.save.v1'));
  delete raw.st.rainMem; delete raw.st.droughtMem;
  for (const arrK of ['prey', 'pred', 'dec', 'scav']) for (const r of raw[arrK]) { delete r.st; if (r.t) { delete r.t.tim; delete r.t.agg; } }
  globalThis.localStorage.setItem('bioma3d.save.v1', JSON.stringify(raw));
  assert.strictEqual(loadHandling(), true);
  assert.strictEqual(ST.rainMem, 0); assert.strictEqual(ST.droughtMem, 0);
  assert.strictEqual(preyCells[0].stam, 1);
  assert.strictEqual(preyCells[0].t.tim, 1);
  clearWorld(); seed();
});

ok('stagni: generati dal seed, piatti, deterministici; le celle bevono dallo stagno', () => {
  cfg.setSeed(777); terrain.initTerrain(777);
  const a = JSON.stringify(terrain.ponds);
  assert.ok(terrain.ponds.length >= 1 && terrain.ponds.length <= 4, 'numero stagni: ' + terrain.ponds.length);
  for (const p of terrain.ponds) {
    assert.ok(p.r >= 12 && p.r <= 25, 'raggio stagno: ' + p.r);
    assert.ok(p.h > cfg.WATER_Y + 0.5, 'quota stagno sopra il mare: ' + p.h);
    assert.ok(p.maxH - p.minH <= 1.3, 'dislivello interno: ' + (p.maxH - p.minH));
  }
  cfg.setSeed(777); terrain.initTerrain(777);
  assert.strictEqual(JSON.stringify(terrain.ponds), a, 'stagni deterministici');
  const p = terrain.ponds[0];
  assert.strictEqual(terrain.nearPond(p.x, p.z, 0), true, 'centro nello stagno');
  assert.strictEqual(terrain.nearPond(p.x + 5000, p.z, 0), false, 'lontano fuori');
  // bere dallo stagno: sete azzerata
  clearWorld(); ST.storm = null; ST.rainMem = 0; ST.droughtMem = 0; ST.seasonIdx = 0;
  const c = new Cell(p.x, p.z, 'prey', { speed: 0.001, size: 2, sense: 40, eff: 1, hue: 160, res: 0, tim: 1, herd: 1, agg: 1, terr: 1, maxAge: 999 });
  c.thirst = 0.9; preyCells.push(c);
  c.tick(1 / 30);
  assert.strictEqual(c.thirst, 0, 'sete azzerata allo stagno: ' + c.thirst);
  c.destroy(); clearWorld();
});

ok('cascate: generate dal seed sui tratti ripidi, deterministiche', () => {
  cfg.setSeed(42); terrain.initTerrain(42);
  const a = JSON.stringify(terrain.waterfalls.map(w => [w.x, w.z, w.drop]));
  assert.ok(terrain.waterfalls.length >= 1 && terrain.waterfalls.length <= 6, 'numero cascate: ' + terrain.waterfalls.length);
  for (const w of terrain.waterfalls) {
    assert.ok(w.drop > 0.4, 'dislivello cascata: ' + w.drop);
    assert.ok(w.pts && w.pts.length >= 3, 'tratto cascata');
  }
  cfg.setSeed(42); terrain.initTerrain(42);
  assert.strictEqual(JSON.stringify(terrain.waterfalls.map(w => [w.x, w.z, w.drop])), a, 'cascate deterministiche');
});

ok('latifoglie e funghi: presenti nel piano vegetazione e deterministici', () => {
  cfg.setSeed(777); terrain.initTerrain(777);
  const plan = veg.planVegetation();
  assert.ok(plan.broadleaves.length > 50, 'latifoglie: ' + plan.broadleaves.length);
  assert.ok(plan.mushrooms.length > 50, 'funghi: ' + plan.mushrooms.length);
  const sig = plan.broadleaves.length + ':' + plan.mushrooms.length + ':' + Math.round(plan.broadleaves[0].x * 100);
  cfg.setSeed(777); terrain.initTerrain(777);
  const plan2 = veg.planVegetation();
  assert.strictEqual(plan2.broadleaves.length + ':' + plan2.mushrooms.length + ':' + Math.round(plan2.broadleaves[0].x * 100), sig, 'piano deterministico');
});

ok('inseguimento: lock-on persistente oltre il senso e rilascio fuori portata', () => {
  clearWorld(); ST.storm = null; ST.rainMem = 0; ST.droughtMem = 0; ST.seasonIdx = 0;
  const base = { speed: 10, size: 2, eff: 1, hue: 160, res: 0, maxAge: 999, tim: 1, herd: 1, agg: 1, terr: 1 };
  const pred = new Cell(0, 0, 'pred', { ...base, speed: 38, sense: 50, hue: 330 });
  const prey = new Cell(40, 0, 'prey', { ...base, sense: 20 });
  predCells.push(pred); preyCells.push(prey);
  gridPrey.rebuild(preyCells); gridPred.rebuild(predCells);
  pred.move(0.1);
  assert.strictEqual(pred.lock, prey, 'bersaglio agganciato entro il senso');
  assert.ok(pred.lockT > 0, 'timer di aggancio attivo');
  // la preda esce dal senso (50) ma resta entro sense*lockRange (80): il predatore non molla
  prey.x = pred.x + 72;
  gridPrey.rebuild(preyCells); gridPred.rebuild(predCells);
  pred.move(0.1);
  assert.strictEqual(pred.lock, prey, 'aggancio mantenuto oltre il senso');
  // oltre sense*lockRange: il bersaglio viene rilasciato
  prey.x = pred.x + 95;
  gridPrey.rebuild(preyCells); gridPred.rebuild(predCells);
  pred.move(0.1);
  assert.strictEqual(pred.lock, null, 'bersaglio rilasciato fuori portata');
  pred.destroy(); prey.destroy(); clearWorld();
});

ok('eventi a catena: fuoco -> carcasse e pioggia -> vegetazione generano voci in cronaca', () => {
  cfg.setSeed(4242); terrain.initTerrain(4242); resetSim();
  chron.chronReset();
  clearWorld();
  ST.storm = null; ST.wxNext = { at: ST.simT + 9999, type: 'rain', soon: true };
  ST.rainMem = 0; ST.droughtMem = 0;
  // fuoco che si spegne con abbastanza carcasse
  for (let i = 0; i < cfg.CFG.chain.fireCarcasses; i++) {
    const k = new Carcass(1000 + i, 1000, 40); carcasses.push(k);
  }
  ST.fire = { x: 0, z: 0, r: 10, t: 0, dur: 0.001 };
  sim(0.02);
  assert.strictEqual(ST.fire, null, 'fuoco spento');
  assert.ok(chron.chronAll().some(e => /Cascata ecologica/.test(e.text)), 'cascata fuoco in cronaca');
  // pioggia sopra soglia -> cascata vegetazione (una sola volta con isteresi)
  ST.rainMem = 0; ST.droughtMem = 0;
  resetSim();
  chron.chronReset();
  ST.storm = null; ST.wxNext = { at: ST.simT + 9999, type: 'rain', soon: true };
  ST.rainMem = cfg.CFG.chain.bloomAt + 0.02;
  sim(0.01);
  const n1 = chron.chronAll().filter(e => /pioggia risveglia/.test(e.text)).length;
  sim(0.01);
  const n2 = chron.chronAll().filter(e => /pioggia risveglia/.test(e.text)).length;
  assert.strictEqual(n1, 1, 'voce cascata pioggia presente');
  assert.strictEqual(n2, 1, 'nessun doppione (isteresi)');
  ST.rainMem = 0; ST.droughtMem = 0;
  // ripristina seed 777 (come atteso dalle sezioni successive: 05-persistence)
  cfg.setSeed(777); terrain.initTerrain(777); resetSim();
});
