// Smoke test Bioma 3D — come lanciarlo (dalla root del progetto):
//   node tests/smoke.test.mjs
// Il modello (entities.js/sim.js/state.js/grid.js/config.js) e' puro
// (nessun import di three.js/scene.js): gira senza stub headless.
// Strategia: (1) unit test puro su grid.js e config.js;
// (2) test di simulazione headless (300 tick);
// (3) round-trip di persistence.js su un finto localStorage globale.
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(new URL('.', import.meta.url)));

// finto localStorage PRIMA di importare config.js (legge il seed all'avvio)
const mem = new Map();
globalThis.localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
  clear: () => mem.clear(),
};

let pass = 0;
function ok(name, fn) {
  try { fn(); console.log('  ok - ' + name); pass++; }
  catch (e) { console.error('  FAIL - ' + name + ': ' + e.message); process.exitCode = 1; }
}

/* ---------- 1. grid.js (modulo puro) ---------- */
console.log('grid.js');
const { SpatialGrid } = await import(pathToFileURL(path.join(root, 'js/grid.js')).href);
ok('insert/query/radius', () => {
  const g = new SpatialGrid(10, 100);
  const a = { x: 0, z: 0 }, b = { x: 90, z: 90 }, c = { x: 5, z: 5 };
  g.insert(a); g.insert(b); g.insert(c);
  let hit = [];
  g.query(0, 0, 10, o => hit.push(o));
  assert.ok(hit.includes(a) && hit.includes(c));
  assert.ok(!hit.includes(b), 'lontano non deve comparire');
});
ok('remove', () => {
  const g = new SpatialGrid(10, 100);
  const a = { x: 3, z: 4 };
  g.insert(a);
  g.remove(a);
  let n = 0;
  g.query(3, 4, 10, () => n++);
  assert.strictEqual(n, 0);
});
ok('boundary (fuori griglia non crasha)', () => {
  const g = new SpatialGrid(10, 50);
  g.insert({ x: 1e6, z: -1e6 });
  let n = 0;
  g.query(0, 0, 20, () => n++);
  assert.ok(n >= 0);
  g.query(1e6, -1e6, 5, () => {});
});
ok('rebuild sostituisce il contenuto', () => {
  const g = new SpatialGrid(10, 100);
  g.insert({ x: 0, z: 0 });
  g.rebuild([{ x: 50, z: 50 }]);
  let found = false;
  g.query(50, 50, 5, () => { found = true; });
  assert.ok(found);
  g.query(0, 0, 5, o => assert.fail('vecchio oggetto ancora in griglia'));
});

/* ---------- 2. config.js RNG deterministico ---------- */
console.log('config.js RNG');
const cfg = await import(pathToFileURL(path.join(root, 'js/config.js')).href);
// mondo procedurale deterministico per i test: seed fisso + initTerrain (fase 1:
// il terreno è funzione pura del seed — ogni setSeed del mondo va accompagnato)
cfg.setSeed(4242);
const terrain = await import(pathToFileURL(path.join(root, 'js/terrain.js')).href);
terrain.initTerrain(4242);
ok('stesso seed -> stessa sequenza', () => {
  cfg.setSeed(12345);
  const s1 = Array.from({ length: 50 }, () => cfg.rng());
  cfg.setSeed(12345);
  const s2 = Array.from({ length: 50 }, () => cfg.rng());
  assert.deepStrictEqual(s1, s2);
  assert.notDeepStrictEqual(s1, Array.from({ length: 50 }, () => cfg.rng()));
});
ok('getSeed/setSeed coerenti', () => {
  cfg.setSeed(777);
  assert.strictEqual(cfg.getSeed(), 777);
});
ok('stato RNG serializzabile: il flusso riprende dopo il ripristino', () => {
  cfg.setSeed(31337);
  cfg.rng(); cfg.rng();
  const st = cfg.getRngState();
  const a = cfg.rng(), b = cfg.rng();
  cfg.setSeed(999); cfg.rng();            // flusso disturbato
  cfg.setRngState(st);
  assert.strictEqual(cfg.rng(), a);
  assert.strictEqual(cfg.rng(), b);
});

ok('urlSeed: URL con ?seed= -> seed estratto', () => {
  assert.strictEqual(cfg.urlSeed('http://example.com/?seed=42'), 42);
  assert.strictEqual(cfg.urlSeed('http://example.com/?seed=42&x=1'), 42);
  assert.strictEqual(cfg.urlSeed('http://example.com/?x=1&seed=123456'), 123456);
});
ok('urlSeed: valori non validi -> 0', () => {
  assert.strictEqual(cfg.urlSeed('http://example.com/'), 0);
  assert.strictEqual(cfg.urlSeed('http://example.com/?seed=0'), 0);
  assert.strictEqual(cfg.urlSeed('http://example.com/?seed=abc'), 0);
  assert.strictEqual(cfg.urlSeed('http://example.com/?seed=-1'), 0);
  assert.strictEqual(cfg.urlSeed('http://example.com/?seed=4294967296'), 0);
  assert.strictEqual(cfg.urlSeed(''), 0);
});
ok('urlSeed: uint32 max accettato', () => {
  assert.strictEqual(cfg.urlSeed('http://example.com/?seed=4294967295'), 4294967295);
});

/* ---------- 2b. versione build (js/version.js — generata da scripts/set-version.mjs) ---------- */
console.log('versione build');
const { VERSION } = await import(pathToFileURL(path.join(root, 'js/version.js')).href);
ok('VERSION: timestamp build AAAA.MM.GG.HH.mm', () => {
  assert.match(VERSION, /^\d{4}\.\d{2}\.\d{2}\.\d{2}\.\d{2}$/);
});

/* ---------- 3. modello puro (nessun three/scene) ---------- */
console.log('modello puro');
const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses } = await import(pathToFileURL(path.join(root, 'js/state.js')).href);
const { gridPrey, gridPred, gridFood, gridCarc } = await import(pathToFileURL(path.join(root, 'js/grid.js')).href);
const { Cell, Food, Carcass, seed, spawnFoodIfNeeded, clearWorld, infectChanceFor } = await import(pathToFileURL(path.join(root, 'js/entities.js')).href);
const { sim, resetSim, updateAverages } = await import(pathToFileURL(path.join(root, 'js/sim.js')).href);
const { fxQueue } = await import(pathToFileURL(path.join(root, 'js/fx.js')).href);

ok('Cell non importa three/scene ed e\' modello puro', () => {
  const c = new Cell(0, 0, 'prey');
  assert.ok(!('mesh' in c) && !('group' in c) && !('nucleus' in c), 'Cell non deve avere meshes');
  assert.ok(!('group' in c), 'Cell non deve avere gruppi 3D');
  c.destroy();
});
ok('Food/Carcass: dati puri', () => {
  const f = new Food(5, 5);
  assert.strictEqual(f.x, 5); assert.strictEqual(f.eaten, false);
  assert.ok(!('mesh' in f), 'Food non deve avere mesh');
  f.destroy();
  const k = new Carcass(5, 5, 120);
  assert.strictEqual(k.hue, 120);
  assert.ok(!('mesh' in k), 'Carcass non deve avere mesh');
  k.destroy();
});
ok('pushFx: gli eventi flash entrano in fxQueue', () => {
  resetSim();
  fxQueue.length = 0;
  const c = new Cell(0, 0, 'pred');
  // force attack: altra preda vicina dentro r+3
  const p = new Cell(0.5, 0.5, 'prey');
  p.x = c.x; p.z = c.z;
  p.t = { ...p.t, speed: 0, size: 1 };  // fermo per compattezza
  gridPrey.rebuild([p]);               // metti la preda nella griglia
  c.tick(1 / 30);
  assert.ok(fxQueue.length >= 1, 'flash atteso in fxQueue');
  assert.strictEqual(fxQueue[0].type, 'flash');
  p.destroy(); c.destroy();
});

/* ---------- 3b. inspect.js — ispezione del terreno (issue #5: scheda zona) ---------- */
console.log('inspect.js (ispezione terreno)');
const { zoneInfo, foodNear, foodLabel, biomeLabel, heightClass, INSPECT_FOOD_R } =
  await import(pathToFileURL(path.join(root, 'js/inspect.js')).href);

ok('riverDistAt: deterministico + vicino al fiume + Infinity lontano', () => {
  const p = terrain.rivers[0][0];                 // punto del centro fiume (seed 4242: 3 fiumi)
  const d1 = terrain.riverDistAt(p.x, p.z), d2 = terrain.riverDistAt(p.x, p.z);
  assert.strictEqual(d1, d2, 'stesso punto -> stessa distanza');
  assert.ok(d1 < cfg.RIVER_W, 'sul letto fiume la distanza deve essere < RIVER_W');
  assert.strictEqual(terrain.riverDistAt(1000, 1000), Infinity, 'fuori influenza = Infinity');
});

ok('zoneInfo: coerente con heightAt/moistureAt e deterministico', () => {
  const a = zoneInfo(10, -20), b = zoneInfo(10, -20);
  assert.strictEqual(a.h, terrain.heightAt(10, -20));
  assert.strictEqual(a.moisture, terrain.moistureAt(10, -20));
  assert.deepStrictEqual(a, b, 'stesso stato -> stessa scheda');
  assert.ok(a.moisture >= 0 && a.moisture <= 1, 'umidità fuori [0,1]');
});

ok('zoneInfo: punto sommerso -> scheda acqua (depth > 0)', () => {
  let wp = null;                                  // cerca il mare scandendo verso l'esterno
  // issue #8: l'isola nuova è più grande (terra ~44% del quadrato vs ~18%) —
  // il mare profondo parte oltre 1200u (misurato: prima cella < WATER_Y−1 a
  // ~1335u su seed 4242); la scansione arriva a 2000 (copertura heightmap).
  for (let r = 50; r < 2000; r += 5) {
    if (terrain.heightAt(r, 0) < cfg.WATER_Y - 1) { wp = { x: r, z: 0 }; break; }
  }
  assert.ok(wp, 'nessun punto sommerso trovato');
  const info = zoneInfo(wp.x, wp.z);
  assert.ok(info.water, 'punto sotto WATER_Y deve essere acqua');
  assert.ok(info.depth > 1, 'profondità attesa > 1u');
  assert.strictEqual(info.heightClass, 'sommersa');
});

ok('zoneInfo: punto emerso -> terra (depth = 0, bioma valido)', () => {
  let lp = null;
  for (let r = 0; r < 400; r += 2) {
    if (terrain.heightAt(r, 0) > 0.2) { lp = { x: r, z: 0 }; break; }
  }
  assert.ok(lp, 'nessun punto emerso trovato');
  const info = zoneInfo(lp.x, lp.z);
  assert.ok(!info.water && info.depth === 0, 'terra emersa: depth = 0');
  assert.ok(['arido', 'sub-umido', 'umido'].includes(info.biome), 'bioma sconosciuto: ' + info.biome);
});

ok('etichette: heightClass/biomeLabel/foodLabel alle soglie', () => {
  assert.strictEqual(heightClass(cfg.WATER_Y - 0.1), 'sommersa');
  assert.strictEqual(heightClass(-1.0), 'spiaggia');
  assert.strictEqual(heightClass(0.5), 'piana');
  assert.strictEqual(heightClass(5), 'collina');
  assert.strictEqual(heightClass(8), 'monte');
  assert.strictEqual(biomeLabel(0.1), 'arido');
  assert.strictEqual(biomeLabel(0.5), 'sub-umido');
  assert.strictEqual(biomeLabel(0.9), 'umido');
  assert.strictEqual(foodLabel(0), 'assente');
  assert.strictEqual(foodLabel(4), 'scarso');
  assert.strictEqual(foodLabel(14), 'moderato');
  assert.strictEqual(foodLabel(15), 'abbondante');
});

ok('foodNear: conta solo cibo non mangiato nel raggio (foodList, non gridFood)', () => {
  const x = 30, z = -40;
  const base = foodNear(x, z);
  const added = [];
  for (let i = 0; i < 3; i++) { const f = { x: x + i * 0.5, z, eaten: false }; foodList.push(f); added.push(f); }
  assert.strictEqual(foodNear(x, z), base + 3, 'cibo nel raggio non contato');
  added[2].eaten = true;
  assert.strictEqual(foodNear(x, z), base + 2, 'cibo mangiato non deve contare');
  const far = { x: x + INSPECT_FOOD_R + 10, z, eaten: false }; foodList.push(far); added.push(far);
  assert.strictEqual(foodNear(x, z), base + 2, 'cibo fuori raggio non deve contare');
  for (const f of added) { const i = foodList.indexOf(f); if (i >= 0) foodList.splice(i, 1); }
  assert.strictEqual(foodNear(x, z), base, 'pulizia: il conteggio torna al baseline');
});

ok('zoneInfo: moltiplicatore cibo = stagione × meteo (sereno e tempesta)', () => {
  const season = cfg.SEASONS[ST.seasonIdx];
  ST.storm = null;
  let info = zoneInfo(0, 0);
  assert.strictEqual(info.foodMul, season.foodMul, 'sereno: wxFoodMul = 1');
  assert.strictEqual(info.wxFoodMul, 1);
  assert.strictEqual(info.wxType, null);
  ST.storm = { type: 'storm' };
  info = zoneInfo(0, 0);
  assert.strictEqual(info.foodMul, season.foodMul * cfg.CFG.weather.types.storm.food);
  assert.strictEqual(info.wxType, 'storm');
  ST.storm = null;                                // ripristino: i test seguenti si aspettano sereno
});

/* ---------- 3c. inspect.js — modalità griglia d'ispezione (issue #5, opzionale) ---------- */
console.log('inspect.js (griglia ispezione)');
const { GRID_CELL, GRID_N, GRID_MODES, GRID_LABELS, GRID_QUOTA_COLORS,
  gridColorQuota, gridColorMoisture, gridColorFood, gridColor } =
  await import(pathToFileURL(path.join(root, 'js/inspect.js')).href);

ok('griglia: copre il mondo + modalità/etichette complete', () => {
  assert.strictEqual(GRID_N * GRID_CELL, cfg.WORLD * 2, 'la griglia deve coprire [-WORLD, +WORLD]');
  assert.deepStrictEqual(GRID_MODES, ['umidita', 'quota', 'cibo']);
  for (const m of GRID_MODES) assert.ok(GRID_LABELS[m], 'etichetta mancante per ' + m);
});

ok('gridColorQuota: una classe = un colore (soglie heightClass)', () => {
  assert.strictEqual(gridColorQuota(cfg.WATER_Y - 0.1), GRID_QUOTA_COLORS.sommersa);
  assert.strictEqual(gridColorQuota(-1.0), GRID_QUOTA_COLORS.spiaggia);
  assert.strictEqual(gridColorQuota(0.5), GRID_QUOTA_COLORS.piana);
  assert.strictEqual(gridColorQuota(5), GRID_QUOTA_COLORS.collina);
  assert.strictEqual(gridColorQuota(8), GRID_QUOTA_COLORS.monte);
  const uniq = new Set(Object.values(GRID_QUOTA_COLORS));
  assert.strictEqual(uniq.size, 5, 'le 5 classi devono avere colori distinti');
});

ok('gridColorMoisture: stop arido/sub-umido/umido + clamp fuori range', () => {
  assert.strictEqual(gridColorMoisture(0), 0xc98f3d, 'm=0 -> arido');
  assert.strictEqual(gridColorMoisture(0.5), 0x4a9c46, 'm=0.5 -> sub-umido');
  assert.strictEqual(gridColorMoisture(1), 0x2a6ad0, 'm=1 -> umido');
  assert.strictEqual(gridColorMoisture(-1), 0xc98f3d, 'clamp inferiore');
  assert.strictEqual(gridColorMoisture(2), 0x2a6ad0, 'clamp superiore');
  const mid = gridColorMoisture(0.25);            // interpolato: né stop 0 né stop 1
  assert.notStrictEqual(mid, 0xc98f3d);
  assert.notStrictEqual(mid, 0x2a6ad0);
});

ok('gridColorFood: soglie 0/<3/<8/≥8 con colori distinti', () => {
  const c0 = gridColorFood(0), c1 = gridColorFood(2), c5 = gridColorFood(7), c9 = gridColorFood(9);
  assert.strictEqual(new Set([c0, c1, c5, c9]).size, 4, 'i 4 livelli devono distinguersi');
  assert.strictEqual(gridColorFood(3), c5, 'n=3 è moderato (soglia <8)');
});

ok('gridColor: dispatch per modalità + deterministico', () => {
  assert.strictEqual(gridColor('quota', 5, 0.5, 3), gridColorQuota(5));
  assert.strictEqual(gridColor('cibo', 5, 0.5, 9), gridColorFood(9));
  assert.strictEqual(gridColor('umidita', 5, 0.5, 9), gridColorMoisture(0.5));
  assert.strictEqual(gridColor('quota', 0.5, 0.9, 0), gridColor('quota', 0.5, 0.1, 99),
    'il dispatch non deve dipendere da input non usati dalla modalità');
});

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

/* ---------- 4b. issue #6 — resistenza alle malattie (tratto ereditabile) ---------- */
console.log('resistenza (issue #6)');
ok('resistenza: default alla nascita in [resMin, resMax]', () => {
  const D = cfg.CFG.disease;
  for (let i = 0; i < 20; i++) {
    const c = new Cell(0, 0, 'prey');
    assert.ok(c.t.res >= D.resMin && c.t.res <= D.resMax, 'res alla nascita fuori range: ' + c.t.res);
    c.destroy();
  }
});
ok('resistenza: compat save — trait senza res -> 0, clamp difensivo', () => {
  const base = { speed: 1, size: 2, sense: 10, eff: 1, hue: 0 };
  const old = new Cell(0, 0, 'prey', { ...base });                    // save v3: niente res
  assert.strictEqual(old.t.res, 0, 'save vecchio senza res -> 0');
  const hi = new Cell(0, 0, 'prey', { ...base, res: 5 });
  assert.strictEqual(hi.t.res, cfg.CFG.clamp.res[1], 'res fuori range -> clamp alto');
  const lo = new Cell(0, 0, 'prey', { ...base, res: -2 });
  assert.strictEqual(lo.t.res, cfg.CFG.clamp.res[0], 'res negativa -> clamp basso');
  const nan = new Cell(0, 0, 'prey', { ...base, res: 'abc' });
  assert.strictEqual(nan.t.res, 0, 'res non numerica -> 0');
  old.destroy(); hi.destroy(); lo.destroy(); nan.destroy();
});
ok('resistenza: infectChanceFor scala con la resistenza del ricevente', () => {
  const ic = cfg.CFG.disease.infectChance;
  assert.strictEqual(infectChanceFor(0), ic, 'res=0 -> infezione base');
  assert.ok(Math.abs(infectChanceFor(0.5) - ic * 0.5) < 1e-12, 'res=0.5 -> rischio dimezzato');
  assert.ok(infectChanceFor(cfg.CFG.clamp.res[1]) < ic * 0.11, 'res max -> rischio ridotto oltre l\'89%');
  assert.strictEqual(infectChanceFor(undefined), ic, 'res assente -> infezione base');
  assert.strictEqual(infectChanceFor(NaN), ic, 'res NaN -> infezione base');
});
ok('resistenza: costo metabolico deterministico (ratio decay esatto)', () => {
  clearWorld();
  ST.storm = null;                        // niente meteo che alteri il decay
  const D = cfg.CFG.disease;
  // due prede isolate (400u: fuori dal raggio crowd/contagio), stessa energia
  const mk = (res, x) => {
    const c = new Cell(x, 0, 'prey', { speed: 0, size: 2, sense: 200, eff: 1, hue: 160, res });
    c.energy = 100; preyCells.push(c); return c;
  };
  const a = mk(0, 1000), b = mk(0.5, 1400);
  for (let i = 0; i < 10; i++) { a.tick(0.1); b.tick(0.1); }
  const ratio = (100 - b.energy) / (100 - a.energy);
  const expect = 1 + 0.5 * D.resCost;     // decay × (1 + res·resCost)
  assert.ok(Math.abs(ratio - expect) < 1e-9, `ratio decay ${ratio} != atteso ${expect}`);
  a.destroy(); b.destroy();
  clearWorld(); seed();
});
ok('resistenza: sollievo sintomi da infetti (decay-extra ridotto dalla res)', () => {
  clearWorld();
  ST.storm = null;
  const D = cfg.CFG.disease;
  // due prede infette isolate, stessa energia: la res riduce il decay-extra
  const mk = (res, x) => {
    const c = new Cell(x, 0, 'prey', { speed: 0, size: 2, sense: 200, eff: 1, hue: 160, res });
    c.inf = 30; c.energy = 100; preyCells.push(c); return c;
  };
  const a = mk(0, 1000), b = mk(0.5, 1400);
  for (let i = 0; i < 10; i++) { a.tick(0.1); b.tick(0.1); }
  // decay atteso: base × decayMulEff × (1 + res·resCost); res=0 → decayMul pieno
  const mulA = D.decayMul;                                    // res 0: nessun sollievo
  const mulB = 1 + (D.decayMul - 1) * (1 - 0.5 * D.resSymptom);
  const expect = (mulB * (1 + 0.5 * D.resCost)) / (mulA * 1);
  const ratio = (100 - b.energy) / (100 - a.energy);
  assert.ok(Math.abs(ratio - expect) < 1e-9, `ratio decay infetti ${ratio} != atteso ${expect}`);
  assert.ok(mulB < mulA, 'il sollievo sintomi deve ridurre il decay-extra');
  a.destroy(); b.destroy();
  clearWorld(); seed();
});
ok('resistenza: eredità con mutazione + clamp alla divisione', () => {
  clearWorld();
  const base = { speed: 20, size: 2, sense: 50, eff: 1.2, hue: 160 };
  const p = new Cell(0, 0, 'prey', { ...base, res: 0.4 });
  p.age = p.t.maxAge * 0.5;               // adulto (gate di maturità: juvenile non si divide)
  p.energy = cfg.CFG.splitEnergy;         // sopra soglia: divide() genera il figlio
  p.divide();
  assert.strictEqual(preyCells.length, 1, 'un figlio deve essere nato');
  const child = preyCells[0];
  assert.ok(child.t.res >= 0.4 * 0.9 - 1e-12 && child.t.res <= 0.4 * 1.1 + 1e-12,
    'res ereditata con mutazione ±10%: ' + child.t.res);
  child.destroy();
  // clamp: dalla res massima non può nascere oltre clamp.res
  const q = new Cell(10, 0, 'prey', { ...base, res: cfg.CFG.clamp.res[1] });
  q.age = q.t.maxAge * 0.5;               // adulto
  q.energy = cfg.CFG.splitEnergy;
  q.divide();
  const c2 = preyCells[1];
  assert.ok(c2.t.res <= cfg.CFG.clamp.res[1] + 1e-12, 'res del figlio oltre il clamp: ' + c2.t.res);
  c2.destroy(); p.destroy(); q.destroy();
  clearWorld(); seed();
});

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
ok('evolve: sampleEvolution copre 4 specie × 6 tratti', () => {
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

/* ---------- 4d. issue #4 — js/veg.js (piani di vegetazione puri) ---------- */
console.log('veg.js (issue #4)');
const veg = await import(pathToFileURL(path.join(root, 'js/veg.js')).href);
terrain.initTerrain(4242);
const planA = veg.planVegetation();

ok('veg: piano deterministico (stesso seed = stesso piano)', () => {
  assert.deepStrictEqual(planA, veg.planVegetation());
});

ok('veg: non consuma il flusso RNG di simulazione', () => {
  const s0 = cfg.getRngState();
  veg.planVegetation();
  assert.strictEqual(cfg.getRngState(), s0, 'planVegetation ha toccato lo stato RNG');
});

ok('veg: tutte le categorie rispettano le cap', () => {
  for (const k of Object.keys(veg.VEG_CAPS)) {
    assert.ok(planA[k].length <= veg.VEG_CAPS[k], k + ': ' + planA[k].length + ' > cap ' + veg.VEG_CAPS[k]);
  }
});

ok('veg: categorie popolate (massi = regressione: soglia antica h>=2.5 => sempre 0)', () => {
  assert.ok(planA.trees.length > 1500, 'pini: ' + planA.trees.length);
  assert.ok(planA.rocks.length > 100, 'massi: ' + planA.rocks.length);
  assert.ok(planA.bushes.length > 800, 'cespugli: ' + planA.bushes.length);
  assert.ok(planA.grass.length > 1500, 'erba: ' + planA.grass.length);
  assert.ok(planA.flowers.length > 300, 'fiori: ' + planA.flowers.length);
  assert.ok(planA.stumps.length > 100, 'ceppi: ' + planA.stumps.length);
  assert.ok(planA.outcrops.length > 50, 'affioramenti: ' + planA.outcrops.length);
  assert.ok(planA.reeds.length > 50, 'canne: ' + planA.reeds.length);
  assert.ok(planA.willows.length > 5, 'salici: ' + planA.willows.length);
});

ok('veg: nulla piazzato sott\'acqua; colori fiori nella palette', () => {
  for (const k of Object.keys(veg.VEG_CAPS)) {
    for (const it of planA[k]) {
      assert.ok(terrain.heightAt(it.x, it.z) > cfg.WATER_Y,
        k + ' sommerso a (' + it.x.toFixed(0) + ',' + it.z.toFixed(0) + ')');
    }
  }
  for (const f of planA.flowers) {
    assert.ok(f.col >= 0 && f.col < veg.FLOWER_COLORS.length, 'col fiori fuori palette: ' + f.col);
  }
});

ok('veg: bosco/massi/affioramenti fuori dal fiume; canne e salici agganciati ad esso', () => {
  for (const t of planA.trees) assert.ok(!terrain.nearRiver(t.x, t.z, 30), 'pino nel letto fiume');
  for (const r of planA.rocks) assert.ok(!terrain.nearRiver(r.x, r.z, 3), 'masso nel letto fiume');
  for (const o of planA.outcrops) assert.ok(!terrain.nearRiver(o.x, o.z, 12), 'affioramento nel letto fiume');
  // canne/salici: distanza dalla polilinea fluviale più vicina <= banda +
  // margine stationamento (~10u lungo la polilinea) — a caso fallirebbe
  const minDistToRiver = (x, z) => {
    let m = Infinity;
    for (const pts of terrain.rivers) for (const p of pts) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < m) m = d;
    }
    return m;
  };
  assert.ok(terrain.rivers.length > 0, 'seed 4242 deve avere fiumi');
  for (const r of planA.reeds) assert.ok(minDistToRiver(r.x, r.z) <= 40, 'canna a ' + minDistToRiver(r.x, r.z).toFixed(0) + 'u dal fiume');
  for (const w of planA.willows) assert.ok(minDistToRiver(w.x, w.z) <= 62, 'salice a ' + minDistToRiver(w.x, w.z).toFixed(0) + 'u dal fiume');
});

ok('veg: ceppi derivati dai pini (entro 14u dal pino madre)', () => {
  for (const s of planA.stumps) {
    let nearest = Infinity;
    for (const t of planA.trees) {
      const d = Math.hypot(t.x - s.x, t.z - s.z);
      if (d < nearest) nearest = d;
      if (nearest <= 14) break;
    }
    assert.ok(nearest <= 14, 'ceppo isolato: pino più vicino a ' + nearest.toFixed(1) + 'u');
  }
});

ok('veg: seed diverso => piano diverso (il seed guida il paesaggio)', () => {
  terrain.initTerrain(99);
  const p99 = veg.planVegetation();
  assert.notStrictEqual(planA.trees[0].x, p99.trees[0].x, 'primo pino identico su seed diversi');
  terrain.initTerrain(4242);               // ripristina il mondo dei test
});

/* ---------- 4e. chronicle.js (cronaca del bioma) ---------- */
console.log('chronicle.js (cronaca)');
const chron = await import(pathToFileURL(path.join(root, 'js/chronicle.js')).href);
const { startStorm, startFire, startOutbreak, updateSeason } =
  await import(pathToFileURL(path.join(root, 'js/sim.js')).href);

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

/* ---------- 4f. meteo programmato (telegraph) ---------- */
console.log('meteo programmato (telegraph)');
const pers = await import(pathToFileURL(path.join(root, 'js/persistence.js')).href);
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

/* ---------- 4g. branco delle prede (coesione + predazione ai margini) ---------- */
console.log('branco prede');
const { pickPredTarget } = await import(pathToFileURL(path.join(root, 'js/entities.js')).href);

ok('branco: la coesione contrae il gruppo (griglia 3x3 su terra ferma e PIANA)', () => {
  clearWorld();
  // centro "piatto": tutti e 9 i punti della griglia 3x3 (passo 20 > sepR 14,
  // quindi separazione fuori gioco: qui misuriamo solo coesione/jitter).
  // issue #8: anche slopeAt <= 0.10 — su un versato lo steering "preferenza
  // valli" (valleyW) spinge le celle in basso di proposito: misurerebbe il
  // relieue, non il branco (misurato: griglia su collina -> il gruppo si
  // allarga; su piano -> si contrae).
  const OK = (x, z) => terrain.heightAt(x, z) >= cfg.WATER_Y + 0.8 && !terrain.nearRiver(x, z, 5)
    && terrain.slopeAt(x, z) <= 0.10;
  let cx = 0, cz = 0, found = false;
  // issue #8bis: scan ±1200 (il terreno più alto ha il centro di alcuni seed
  // tutto in colline: ±400 non bastava più a trovare una griglia PIANA)
  for (let x = -1200; x <= 1200 && !found; x += 50) {
    for (let z = -1200; z <= 1200 && !found; z += 50) {
      found = true;
      for (let dx = -20; dx <= 20 && found; dx += 20)
        for (let dz = -20; dz <= 20; dz += 20)
          if (!OK(x + dx, z + dz)) { found = false; break; }
      if (found) { cx = x; cz = z; }
    }
  }
  assert.ok(found, 'area di terra ferma trovata');
  const dt = 1 / 30;
  for (let dx = -20; dx <= 20; dx += 20)
    for (let dz = -20; dz <= 20; dz += 20)
      preyCells.push(new Cell(cx + dx, cz + dz, 'prey'));
  // worst case deterministico: tutte le direzioni verso l'esterno — l'allineamento
  // iniziale combatte la coesione; se il gruppo si contrae così, la coesione c'è
  for (const c of preyCells) c.heading = Math.atan2(c.z - cz, c.x - cx);
  const spread = () => {
    let mx = 0, mz = 0;
    for (const c of preyCells) { mx += c.x; mz += c.z; }
    mx /= preyCells.length; mz /= preyCells.length;
    let s = 0;
    for (const c of preyCells) s += Math.hypot(c.x - mx, c.z - mz);
    return s / preyCells.length;
  };
  const d0 = spread();
  for (let t = 0; t < 60; t++) { gridPrey.rebuild(preyCells); for (const c of preyCells) c.move(dt); }
  const d1 = spread();
  assert.ok(d1 < d0 - 0.7, `il gruppo si contrae: ${d0.toFixed(2)} -> ${d1.toFixed(2)}`);
  preyCells.length = 0;
});

ok('branco: il predatore sceglie il ritardatario, non il centro del branco', () => {
  clearWorld();
  const a = new Cell(30, 0, 'prey'); a.nbr = 1;    // isolato: score 30 + 2
  const b = new Cell(30, 2, 'prey'); b.nbr = 12;   // centro branco: score 30 + 24
  preyCells.push(a, b);
  gridPrey.rebuild(preyCells);
  const p = new Cell(0, 0, 'pred');
  assert.strictEqual(pickPredTarget(p), a, 'target = isolato (predExpose premia i margini)');
  preyCells.length = 0;
});

/* ---------- handling time (issue #9): il predatore elabora il pasto ---------- */
console.log('handling time (issue #9)');
const { saveState: saveHandling, loadState: loadHandling } =
  await import(pathToFileURL(path.join(root, 'js/persistence.js')).href);
const { spawnOnLand } = await import(pathToFileURL(path.join(root, 'js/entities.js')).href);

ok('#9: l\'uccisione apre la finestra di elaborazione; la preda successiva è immune', () => {
  clearWorld();
  const pred = new Cell(0, 0, 'pred');
  predCells.push(pred);
  const preyAt = () => {
    const p = new Cell(0, 0, 'prey');
    p.t = { ...p.t, speed: 0, size: 1 };          // ferma e compatta (entro r+3)
    preyCells.push(p);
    gridPrey.rebuild(preyCells);
    return p;
  };
  const p1 = preyAt();
  pred.tick(1 / 30);
  assert.ok(p1.dead, 'prima uccisione: la preda muore');
  assert.ok(pred.handle > cfg.CFG.predHandling - 0.1 && pred.handle <= cfg.CFG.predHandling,
    'dopo l\'uccisione handle = predHandling (un tick gia\' decrementato)');
  const p2 = preyAt();                             // stessa posizione: entro r+3
  pred.handle = cfg.CFG.predHandling;              // finestra piena
  pred.tick(1 / 30);
  assert.ok(!p2.dead, 'in elaborazione: nessuna seconda uccisione');
  pred.handle = 0;                                 // finestra scaduta
  pred.tick(1 / 30);
  assert.ok(p2.dead, 'fuori elaborazione: si caccia di nuovo');
  // cleanup: la seconda uccisione potrebbe aver fatto dividere il predatore
  // (energy >= predSplitEnergy) — distruggiamo TUTTE le celle dei listini
  for (const c of predCells) c.destroy();
  for (const c of preyCells) c.destroy();
  predCells.length = 0; preyCells.length = 0;
});

ok('#9: handle decrementa per tick (come il cooldown di divisione)', () => {
  clearWorld();
  const pred = new Cell(0, 0, 'pred');
  predCells.push(pred);
  pred.handle = 2;
  pred.tick(0.5);
  assert.ok(Math.abs(pred.handle - 1.5) < 1e-9, 'handle -= dt');
  pred.destroy(); predCells.length = 0;
});

ok('#9: il predatore in elaborazione vagola (non congela)', () => {
  clearWorld();
  const s = spawnOnLand();                         // terra ferma e non ripida
  const pred = new Cell(s.x, s.z, 'pred');
  predCells.push(pred);
  pred.handle = 3;
  const x0 = pred.x, z0 = pred.z;
  for (let i = 0; i < 5; i++) pred.move(1 / 30);
  assert.ok(Math.hypot(pred.x - x0, pred.z - z0) > 0.5, 'il predatore in elaborazione si muove');
  pred.destroy(); predCells.length = 0;
});

ok('#9: handle è transiente — non serializzato, azzerato al load', () => {
  clearWorld();
  const pred = new Cell(0, 0, 'pred');
  predCells.push(pred);
  pred.handle = 5;
  saveHandling();
  const raw = JSON.parse(globalThis.localStorage.getItem('bioma3d.save.v1'));
  assert.ok(raw.pred.length >= 1, 'predatore nel save');
  assert.ok(!('handle' in raw.pred[0]), 'handle non deve essere serializzato');
  assert.strictEqual(loadHandling(), true);
  const restored = predCells.find(c => c.kind === 'pred');
  assert.ok(restored && restored.handle === 0, 'al load handle riparte da 0');
});

/* ---------- senescenza (issue #10): le celle invecchiano e muoiono di vecchiaia ---------- */
console.log('senescenza (issue #10)');

ok('#10: age incrementa per tick; a maxAge morte senile + ST.aged', () => {
  clearWorld();
  const s = spawnOnLand();
  const c = new Cell(s.x, s.z, 'prey');
  preyCells.push(c);
  c.t.maxAge = 1;                              // vita breve per il test
  const a0 = ST.aged;
  c.tick(0.5);
  assert.ok(Math.abs(c.age - 0.5) < 1e-9, 'age += dt: ' + c.age);
  assert.ok(!c.dead, 'sotto maxAge: la cella è viva');
  c.tick(0.6);
  assert.ok(c.dead, 'age >= maxAge: morte senile');
  assert.strictEqual(ST.aged, a0 + 1, 'ST.aged incrementa di 1');
  for (const x of preyCells) x.destroy();
  preyCells.length = 0;
});

ok('#10: la morte senile lascia la carcassa (loop di cleanup di sim.js)', () => {
  clearWorld();
  const s = spawnOnLand();
  const c = new Cell(s.x, s.z, 'prey');
  c.t.maxAge = 0.5;
  preyCells.push(c);
  const a0 = ST.aged, k0 = carcasses.length;
  sim(0.6);                                    // un tick: la senescente muore, il loop la ricicla
  assert.ok(!preyCells.includes(c), 'cella morta rimossa dal listino');
  assert.ok(carcasses.length > k0, 'carcassa depositata');
  // la carcassa è al punto di MORTE (move() precede il check di senescenza nel tick)
  assert.ok(carcasses.some(k => k.x === c.x && k.z === c.z), 'carcassa nel punto della morte');
  assert.strictEqual(ST.aged, a0 + 1, 'una sola morte senile (le immigrazioni sono neonate)');
});

ok('#10: maxAge ereditato con mutazione + clamp alla divisione; il child nasce fresh', () => {
  clearWorld();
  ST.seasonIdx = 0;                         // primavera: fertilità max, soglia di divisione minima
  const s = spawnOnLand();
  const p = new Cell(s.x, s.z, 'prey');
  preyCells.push(p);
  p.t.maxAge = 300;
  p.age = 150;                              // adulto (gate di maturità: 150 ≥ 300×matureFrac)
  p.energy = cfg.CFG.splitEnergy + 10;         // sopra soglia: divide al tick
  const g0 = ST.generation;
  p.tick(1 / 30);
  assert.ok(ST.generation > g0, 'divisione avvenuta');
  const child = preyCells.find(c => c !== p);
  assert.ok(child, 'child in preyCells');
  // mut() = rand(-1,1)×rand(0.05,0.10): |mut| <= 0.10 → child ∈ [270, 330]
  assert.ok(child.t.maxAge >= 300 * 0.89 && child.t.maxAge <= 300 * 1.11,
    'maxAge child = genitore × (1±mut): ' + child.t.maxAge);
  assert.ok(child.t.maxAge >= cfg.CFG.clamp.maxAge[0] && child.t.maxAge <= cfg.CFG.clamp.maxAge[1],
    'dentro il clamp');
  assert.strictEqual(child.age, 0, 'il child nasce con age=0');
  for (const x of preyCells) x.destroy();
  preyCells.length = 0;
});

ok('#10: nascita con maxAge nel range del tipo + clamp difensivo (fuori range/NaN)', () => {
  const inRange = (c, range) => c.t.maxAge >= range[0] && c.t.maxAge <= range[1];
  const def = new Cell(0, 0, 'prey');
  assert.ok(inRange(def, cfg.CFG.age.prey), 'prede: maxAge nel range: ' + def.t.maxAge);
  const prd = new Cell(0, 0, 'pred');
  assert.ok(inRange(prd, cfg.CFG.age.pred), 'predatori: maxAge nel range: ' + prd.t.maxAge);
  const hi = new Cell(0, 0, 'prey', { maxAge: 99999 });
  assert.strictEqual(hi.t.maxAge, cfg.CFG.clamp.maxAge[1], 'fuori range alto → clamp');
  const lo = new Cell(0, 0, 'prey', { maxAge: -5 });
  assert.strictEqual(lo.t.maxAge, cfg.CFG.clamp.maxAge[0], 'fuori range basso → clamp');
  const na = new Cell(0, 0, 'prey', { maxAge: NaN });
  assert.ok(inRange(na, cfg.CFG.age.prey), 'NaN → default rand nel range: ' + na.t.maxAge);
  for (const c of [def, prd, hi, lo, na]) c.destroy();
});

ok('#10: round-trip di persistenza di age/maxAge/ST.aged', () => {
  clearWorld();
  const c = new Cell(0, 0, 'prey');
  c.t.maxAge = 250;
  c.age = 42.5;
  preyCells.push(c);
  ST.aged = 7;
  saveHandling();
  preyCells.length = 0;                        // corrompiamo e ricarichiamo
  assert.strictEqual(loadHandling(), true);
  assert.strictEqual(preyCells.length, 1);
  assert.ok(Math.abs(preyCells[0].age - 42.5) < 1e-12, 'age ripristinato: ' + preyCells[0].age);
  assert.ok(Math.abs(preyCells[0].t.maxAge - 250) < 1e-12, 'maxAge (tratto) ripristinato');
  assert.strictEqual(ST.aged, 7, 'ST.aged ripristinato');
  clearWorld();
});

/* ---------- profondità ecologica: ciclo di vita (maturità + riproduzione
   stagionale) e ciclo dei nutrienti (carcasse → suolo). La maturità è derivata
   da maxAge (persistito): nessun bump di save. ---------- */
console.log('ecologia: ciclo di vita + nutrienti');
const { updateCarcasses } = await import(pathToFileURL(path.join(root, 'js/entities.js')).href);

ok('nutrienti: enrichVeg alza la vitalità del suolo, con tetto fertCap', () => {
  veg.resetVegField();                          // v = base ovunque
  const v0 = veg.vegVAt(0, 0);
  veg.enrichVeg(0, 0, 0.1);
  const v1 = veg.vegVAt(0, 0);
  assert.ok(v1 > v0, 'enrichVeg alza v: ' + v0 + ' -> ' + v1);
  for (let i = 0; i < 20; i++) veg.enrichVeg(0, 0, 0.5);   // arricchimenti ripetuti
  assert.ok(veg.vegVAt(0, 0) <= cfg.CFG.eco.fertCap + 1e-9,
    'v oltre il tetto fertCap: ' + veg.vegVAt(0, 0));
  veg.resetVegField();
});

ok('nutrienti: una carcassa che scade arricchisce il suolo (loop morte → suolo)', () => {
  clearWorld();
  veg.resetVegField();
  const s = spawnOnLand();
  const k = new Carcass(s.x, s.z, 40);
  carcasses.push(k);
  const v0 = veg.vegVAt(s.x, s.z);
  k.life = cfg.CFG.carcassLife + 1;             // scaduta: ramo di decomposizione
  updateCarcasses(0.001);
  assert.ok(!carcasses.includes(k), 'carcassa rimossa alla scadenza');
  const v1 = veg.vegVAt(s.x, s.z);
  assert.ok(v1 > v0, 'il suolo si arricchisce: ' + v0 + ' -> ' + v1);
  clearWorld();
  veg.resetVegField();
});

ok('ciclo di vita: il gate di maturità blocca la divisione dei juvenile', () => {
  clearWorld();
  const s = spawnOnLand();
  const p = new Cell(s.x, s.z, 'prey');
  preyCells.push(p);
  p.energy = cfg.CFG.splitEnergy;
  // juvenile (age=0): divide() non produce figli e NON spreca energia
  p.divide();
  assert.strictEqual(preyCells.length, 1, 'il juvenile non si divide');
  assert.strictEqual(p.energy, cfg.CFG.splitEnergy, 'energia conservata (nessun dimezzamento)');
  // adulto (age ≥ maxAge × matureFrac): stessa energia → divide
  p.age = p.t.maxAge * cfg.CFG.life.matureFrac;
  p.divide();
  assert.strictEqual(preyCells.length, 2, "l'adulto si divide");
  assert.ok(p.energy < cfg.CFG.splitEnergy, "l'energia del genitore si dimezza");
  const child = preyCells.find(c => c !== p);
  assert.strictEqual(child.age, 0, 'il child nasce juvenile');
  assert.ok(!child.isMature(), 'il child non è maturo (age=0)');
  for (const c of preyCells) c.destroy();
  preyCells.length = 0;
});

ok('riproduzione stagionale: primavera boom, inverno busta (soglia modulata)', () => {
  clearWorld();
  const s = spawnOnLand();
  const w = new Cell(s.x, s.z, 'prey');
  preyCells.push(w);
  w.t.speed = 0;                                // ferma: nessuna derivà da move()
  w.t.maxAge = 300;
  w.age = 150;                                  // adulta (gate di maturità superato)
  w.energy = cfg.CFG.splitEnergy;               // al cap morbido
  // inverno (repro < 1): soglia sopra il cap → nessuna divisione, energia intatta
  ST.seasonIdx = 3;
  w.tick(1 / 1000);
  assert.strictEqual(preyCells.length, 1, 'inverno: energia al cap, nessuna divisione');
  assert.ok(w.energy > cfg.CFG.splitEnergy * 0.99, 'energia intatta (nessun dimezzamento)');
  // primavera (repro > 1): soglia sotto il cap → stessa energia → divisione
  ST.seasonIdx = 0;
  w.tick(1 / 1000);
  assert.strictEqual(preyCells.length, 2, 'primavera: stessa energia → divisione');
  for (const c of preyCells) c.destroy();
  preyCells.length = 0;
  veg.resetVegField();
  ST.seasonIdx = 0;
});

/* ---------- idratazione (issue #11): sete, ricerca del fiume, morte da disidratazione ---------- */
console.log('idratazione (issue #11)');
const { waterSeekDir } = await import(pathToFileURL(path.join(root, 'js/entities.js')).href);

ok('#11: la sete cresce per tick, modulata da stagione e meteo', () => {
  clearWorld();
  ST.seasonIdx = 0; ST.storm = null;
  const s = spawnOnLand();
  // spawnOnLand esclude nearRiver(…, 15): le celle sono ≥21u dal fiume → non bevono mai
  assert.ok(!terrain.nearRiver(s.x, s.z, 15), 'spawn lontano dal fiume (non bevibile)');
  const c = new Cell(s.x, s.z, 'prey');
  c.energy = 50;                               // fascia media: né fame né divisione
  c.t.maxAge = 1e6;
  c.t.speed = 0;                               // ferma: tick() precede move() — posizione fissa
  preyCells.push(c);
  const W = cfg.CFG.water;
  c.tick(1);
  assert.ok(Math.abs(c.thirst - W.rate * W.season[0]) < 1e-12, 'primavera, meteo sereno: ' + c.thirst);
  ST.seasonIdx = 1;                            // estate: asseta di più
  const t1 = c.thirst;
  c.tick(1);
  assert.ok(Math.abs(c.thirst - (t1 + W.rate * W.season[1])) < 1e-9, 'estate: ' + c.thirst);
  ST.storm = { type: 'drought', t: 5, dur: 10, wind: 0 };   // siccità: accelera
  const t2 = c.thirst;
  c.tick(1);
  assert.ok(Math.abs(c.thirst - (t2 + W.rate * W.season[1] * W.wx.drought)) < 1e-9, 'siccità: ' + c.thirst);
  ST.storm = { type: 'rain', t: 5, dur: 10, wind: 0 };      // pioggia: rallenta
  const t3 = c.thirst;
  c.tick(1);
  assert.ok(Math.abs(c.thirst - (t3 + W.rate * W.season[1] * W.wx.rain)) < 1e-9, 'pioggia: ' + c.thirst);
  ST.storm = null; ST.seasonIdx = 0;
  assert.ok(c.thirst > 0 && !c.dead, 'lontano dall\'acqua: viva e assetata');
  clearWorld();
});

ok('#11: dalla sponda (entro drinkPad) tutti e 4 i tipi bevono, sete azzerata', () => {
  clearWorld();
  ST.seasonIdx = 0; ST.storm = null;
  const pad = cfg.CFG.water.drinkPad;
  let spot = null;
  for (let x = -800; x <= 800 && !spot; x += 6)
    for (let z = -800; z <= 800; z += 6)
      if (terrain.nearRiver(x, z, pad)) { spot = { x, z }; break; }
  assert.ok(spot, 'punto entro drinkPad dalla sponda trovato');
  for (const kind of ['prey', 'pred', 'dec', 'scav']) {
    const c = new Cell(spot.x, spot.z, kind);
    c.energy = 50;
    c.t.maxAge = 1e6;
    c.t.speed = 0;                             // ferma: tick() precede move() — resta sulla sponda
    c.thirst = 0.5;
    c.tick(0.5);                               // la sete cresce, poi beve: netto 0
    assert.strictEqual(c.thirst, 0, kind + ': sete azzerata dalla sponda');
    assert.ok(!c.dead, kind + ': nessuna morte dalla sponda');
    c.destroy();
  }
  clearWorld();
});

ok('#11: sete >= 1 → morte da disidratazione + ST.thirsty; precedenza senile > sete > fame', () => {
  clearWorld();
  ST.seasonIdx = 0; ST.storm = null;
  const s = spawnOnLand();
  // morte da sete: party quasi a 1, un tick lo supera
  const c = new Cell(s.x, s.z, 'prey');
  c.energy = 50; c.t.maxAge = 1e6; c.thirst = 0.999;
  preyCells.push(c);
  c.tick(0.5);
  assert.ok(c.dead, 'sete >= 1: morte da disidratazione');
  assert.strictEqual(ST.thirsty, 1, 'ST.thirsty +1');
  // precedenza: la senescenza (programmata) batte la sete
  const c2 = new Cell(s.x + 3, s.z, 'prey');
  c2.energy = 50; c2.t.maxAge = 1; c2.age = 0.9; c2.thirst = 0.999;
  preyCells.push(c2);
  c2.tick(0.5);
  assert.ok(c2.dead);
  assert.strictEqual(ST.aged, 1, 'senile: ST.aged +1');
  assert.strictEqual(ST.thirsty, 1, 'sete non contata (senile vince)');
  // precedenza: la sete batte la fame
  const c3 = new Cell(s.x + 6, s.z, 'prey');
  c3.energy = 0; c3.t.maxAge = 1e6; c3.thirst = 0.999;
  preyCells.push(c3);
  c3.tick(0.5);
  assert.ok(c3.dead);
  assert.strictEqual(ST.thirsty, 2, 'sete: ST.thirsty +1');
  assert.strictEqual(ST.starved, 0, 'fame non contata (sete vince)');
  clearWorld();
});

ok('#11: la morte da disidratazione lascia la carcassa (loop di cleanup di sim.js)', () => {
  clearWorld();
  ST.seasonIdx = 0; ST.storm = null;
  const s = spawnOnLand();
  const c = new Cell(s.x, s.z, 'prey');
  c.energy = 50; c.t.maxAge = 1e6; c.thirst = 0.999;
  preyCells.push(c);
  gridPrey.rebuild(preyCells);
  const k0 = carcasses.length;
  sim(0.5);                                    // un tick: la disidratata muore, il loop la ricicla
  assert.ok(!preyCells.includes(c), 'cella morta rimossa dal listino');
  assert.strictEqual(ST.thirsty, 1, 'ST.thirsty +1');
  assert.ok(carcasses.length > k0, 'carcassa depositata');
  // la carcassa è al punto di MORTE (move() precede il check di sete nel tick)
  assert.ok(carcasses.some(k => k.x === c.x && k.z === c.z), 'carcassa nel punto della morte');
  clearWorld();
});

ok('#11: waterSeekDir — null fuori dalla zona d\'influenza dei fiumi', () => {
  assert.strictEqual(terrain.riverDistAt(1000, 1000), Infinity, 'lontano dai fiumi = Infinity');
  assert.strictEqual(waterSeekDir(1000, 1000, cfg.CFG.water.seekE), null, 'fuori zona: niente steering');
});

ok('#11: waterSeekDir — banda fluviale: direzione unitaria, passo 2u verso il fiume, deterministica', () => {
  const e = cfg.CFG.water.seekE;
  // banda [6.5, 9.5]: oltre il rimbalzo della sponda (6.8), dentro la zona d'influenza.
  // I punti NaN (bordo di cella esatta con Infinity×0) sono esclusi dal confronto.
  const band = [];
  for (let x = -800; x <= 800; x += 7)
    for (let z = -800; z <= 800; z += 7) {
      const d = terrain.riverDistAt(x, z);
      if (d >= 6.5 && d <= 9.5) band.push({ x, z, d });
    }
  assert.ok(band.length >= 10, 'punti di banda sufficienti: ' + band.length);
  for (const p of band.slice(0, 20)) {
    const dir = waterSeekDir(p.x, p.z, e);
    assert.ok(dir, 'punto di banda con d0 finito → direzione non nulla');
    assert.ok(Math.abs(Math.hypot(dir.x, dir.z) - 1) < 1e-9, 'norma unitaria');
    const d2 = terrain.riverDistAt(p.x + dir.x * 2, p.z + dir.z * 2);
    assert.ok(d2 < p.d, 'passo 2u lungo dir diminuisce la distanza: ' +
      p.d.toFixed(2) + ' → ' + d2.toFixed(2));
    assert.deepStrictEqual(waterSeekDir(p.x, p.z, e), dir, 'deterministica');
  }
});

ok('#11: round-trip di persistenza di thirst/ST.thirsty + clamp difensivo', () => {
  clearWorld();
  const s = spawnOnLand();
  const c = new Cell(s.x, s.z, 'prey');
  c.thirst = 0.42;
  preyCells.push(c);
  ST.thirsty = 3;
  saveHandling();
  preyCells.length = 0;                        // corrompiamo e ricarichiamo
  ST.thirsty = 0;
  assert.strictEqual(loadHandling(), true);
  assert.strictEqual(preyCells.length, 1);
  assert.ok(Math.abs(preyCells[0].thirst - 0.42) < 1e-12, 'sete ripristinata: ' + preyCells[0].thirst);
  assert.strictEqual(ST.thirsty, 3, 'ST.thirsty ripristinato');
  // clamp difensivo: th manomesso fuori [0,1] non dà né morte istantanea né sete eterna
  const key = 'bioma3d.save.v1';
  const raw = JSON.parse(globalThis.localStorage.getItem(key));
  raw.prey[0].th = 5;
  globalThis.localStorage.setItem(key, JSON.stringify(raw));
  assert.strictEqual(loadHandling(), true);
  assert.strictEqual(preyCells[0].thirst, 1, 'th=5 → clamp a 1');
  raw.prey[0].th = -2;
  globalThis.localStorage.setItem(key, JSON.stringify(raw));
  assert.strictEqual(loadHandling(), true);
  assert.strictEqual(preyCells[0].thirst, 0, 'th=-2 → clamp a 0');
  clearWorld();
});

ok('branco: stessa seed = stessa run (determinismo con il branco attivo)', () => {
  const hash = () => {
    resetSim();
    for (let t = 0; t < 60; t++) sim(1 / 30);
    let h = 0;
    for (const c of preyCells) h = (h * 31 + Math.round(c.x * 100) + Math.round(c.z * 100) * 7) | 0;
    return h + ':' + preyCells.length;
  };
  cfg.setSeed(31337);
  const a = hash();
  cfg.setSeed(31337);
  const b = hash();
  assert.strictEqual(a, b, 'stesso seed = stesso mondo');
});

/* ---------- 4h. feedback ecosistema (campo di vitalità: pascolo ↔ cibo ↔ cronaca) ---------- */
console.log('feedback ecosistema');
const { spawnFoodOnLand, foodSpotInfo } = await import(pathToFileURL(path.join(root, 'js/entities.js')).href);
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

/* ---------- 4i. issue #8 — terreno a bande (pianure/colline/montagne) e
   comportamento sensibile alla pendenza: quota nel movimento (salita lenta,
   valli, migrazione stagionale), vantaggio dell'alta quota dei predatori,
   spawn su terreni non ripidi ---------- */
console.log('terreno issue #8');
const { slopeSpeedMul } = await import(pathToFileURL(path.join(root, 'js/entities.js')).href);

terrain.initTerrain(4242);

ok('terrain: slopeAt deterministico e in range', () => {
  let maxS = 0;
  for (let i = 0; i < 400; i++) {
    const x = (cfg.rng() * 2 - 1) * cfg.WORLD * 0.8, z = (cfg.rng() * 2 - 1) * cfg.WORLD * 0.8;
    const s = terrain.slopeAt(x, z);
    assert.ok(s >= 0 && s <= 1.5, 'slope fuori range: ' + s);
    assert.strictEqual(terrain.slopeAt(x, z), s, 'slopeAt non deterministico');
    if (s > maxS) maxS = s;
  }
  assert.ok(maxS > 0.2, 'il terreno deve avere pendenze misurabili (max ' + maxS.toFixed(3) + ')');
});

ok('terrain: bande di quota distinte (p95−p5 ≥ 10u, pendenza p95 ≥ 10%, cime > neve)', () => {
  const hs = [], ss = [];
  for (let i = 0; i < 20000; i++) {
    const x = (cfg.rng() * 2 - 1) * cfg.WORLD, z = (cfg.rng() * 2 - 1) * cfg.WORLD;
    const h = terrain.heightAt(x, z);
    if (h >= cfg.WATER_Y + 0.6) { hs.push(h); ss.push(terrain.slopeAt(x, z)); }
  }
  assert.ok(hs.length > 5000, 'campione di terra sufficiente: ' + hs.length);
  hs.sort((a, b) => a - b); ss.sort((a, b) => a - b);
  const q = (arr, p) => arr[Math.floor(p * (arr.length - 1))];
  const p5 = q(hs, 0.05), p95 = q(hs, 0.95);
  assert.ok(p95 - p5 >= 10, 'dislivello p95−p5 = ' + (p95 - p5).toFixed(2) + 'u < 10');
  assert.ok(q(ss, 0.95) >= 0.10, 'pendenza p95 = ' + q(ss, 0.95).toFixed(3) + ' < 0.10');
  assert.ok(q(hs, 0.99) > cfg.SEASONS[3].snowLine, 'le cime devono superare la neve invernale');
});

ok('terrain: 1-3 fiumi per seed, sorgenti in quota', () => {
  assert.ok(terrain.rivers.length >= 1 && terrain.rivers.length <= 3, 'fiumi: ' + terrain.rivers.length);
  for (const pts of terrain.rivers) {
    const h = terrain.heightAt(pts[0].x, pts[0].z);
    assert.ok(h >= 4.5, 'sorgente troppo bassa (non in quota): h=' + h.toFixed(2));
  }
});

ok('slopeSpeedMul: salita rallenta (floor rispettato), piano/discesa = 1', () => {
  const T = cfg.CFG.terrain;
  // cerca un punto in netta salita verso NE (heading fisso) e uno in discesa
  let up = null, down = null;
  for (let i = 0; i < 4000 && !(up && down); i++) {
    const x = (cfg.rng() * 2 - 1) * cfg.WORLD * 0.7, z = (cfg.rng() * 2 - 1) * cfg.WORLD * 0.7;
    const dh = terrain.heightAt(x + Math.cos(0.7) * 12, z + Math.sin(0.7) * 12) - terrain.heightAt(x, z);
    if (!up && dh > 1.0) up = { x, z, dh };
    if (!down && dh <= -0.5) down = { x, z };
  }
  assert.ok(up, 'deve esistere un punto in salita');
  const mul = slopeSpeedMul(up.x, up.z, 0.7);
  const expect = Math.max(T.upSlopeFloor, 1 - T.upSlopeK * (up.dh / 12));
  assert.ok(mul < 1, 'in salita la velocità deve calare: ' + mul);
  assert.ok(mul >= T.upSlopeFloor - 1e-12, 'floor non rispettato: ' + mul);
  assert.ok(Math.abs(mul - expect) < 1e-9, 'formula: atteso ' + expect + ', ottenuto ' + mul);
  if (down) assert.strictEqual(slopeSpeedMul(down.x, down.z, 0.7), 1, 'in discesa mul = 1');
});

ok('stagioni: migrazione in quota (estate su, inverno giù), neve invernale abbassata', () => {
  const S = cfg.SEASONS;
  assert.strictEqual(S[0].migr, 0, 'primavera: nessuna migrazione');
  assert.ok(S[1].migr > 0, 'estate: le prede salgono in quota');
  assert.strictEqual(S[2].migr, 0, 'autunno: nessuna migrazione');
  assert.ok(S[3].migr < 0, 'inverno: le prede scendono in quota');
  assert.ok(S[3].snowLine !== undefined && S[3].snowLine < 7, 'inverno: snowLine abbassata');
});

cfg.setSeed(4242);
resetSim();
ok('spawn: nessuna cella e nessun cibo su versati ripidi (issue #8)', () => {
  const maxS = cfg.CFG.terrain.spawnSlopeMax;
  const cells = preyCells.concat(predCells, decCells, scavCells);
  for (const c of cells) {
    const s = terrain.slopeAt(c.x, c.z);
    assert.ok(s <= maxS + 1e-9, 'cella su versato (slope ' + s.toFixed(3) + ' > ' + maxS + ')');
  }
  for (const f of foodList) {
    const s = terrain.slopeAt(f.x, f.z);
    assert.ok(s <= maxS + 1e-9, 'cibo su versato (slope ' + s.toFixed(3) + ')');
  }
  assert.ok(cells.length > 300 && foodList.length > 0, 'mondo popolato: ' + cells.length + ' celle, ' + foodList.length + ' cibi');
});

ok('pickPredTarget: a parità di distanza/vizini preferisce la preda più in basso', () => {
  clearWorld();
  // predatore su un'altura + due prede alla STESSA distanza (anello r=40),
  // entrambe più in basso del predatore: il bonus quota (dh × predElev) deve
  // spezzare il pareggio a favore della più bassa (il brute in discesa).
  // Scansione robusta: la prima altura il cui anello ha dislivello >= 1.0 tra
  // il punto più basso e il più alto — indipendente dalla posizione nel flusso
  // RNG (qualsiasi cambio che consuma rng agli spawn sposta questa ricerca).
  let P = null, ring = null;
  const R = 40;
  for (let i = 0; i < 6000 && !P; i++) {
    const x = (cfg.rng() * 2 - 1) * cfg.WORLD * 0.6, z = (cfg.rng() * 2 - 1) * cfg.WORLD * 0.6;
    const h = terrain.heightAt(x, z);
    if (!(h > 8 && terrain.slopeAt(x, z) < 0.15)) continue;
    const rr = [];
    for (let a = 0; a < Math.PI * 2; a += 0.05) {
      const xx = x + Math.cos(a) * R, zz = z + Math.sin(a) * R;
      const hh = terrain.heightAt(xx, zz);
      if (hh >= cfg.WATER_Y + 0.6 && hh < h - 1) rr.push({ x: xx, z: zz, h: hh });
    }
    rr.sort((a, b) => a.h - b.h);
    if (rr.length >= 2 && rr[rr.length - 1].h - rr[0].h >= 1.0) { P = { x, z, h }; ring = rr; }
  }
  assert.ok(P, 'serve un\'altura con anello a dislivello >= 1.0');
  const lo = ring[0], hi = ring[ring.length - 1];
  const pred = new Cell(P.x, P.z, 'pred', { speed: 1, size: 1, sense: R + 20, eff: 1, hue: 340, res: 0 });
  const pLo = new Cell(lo.x, lo.z, 'prey', { speed: 1, size: 1, sense: 40, eff: 1, hue: 160, res: 0 });
  const pHi = new Cell(hi.x, hi.z, 'prey', { speed: 1, size: 1, sense: 40, eff: 1, hue: 160, res: 0 });
  pLo.nbr = 1; pHi.nbr = 1;
  assert.strictEqual(pickPredTarget(pred), pLo, 'il predatore deve preferire la preda più in basso');
  pred.destroy(); pLo.destroy(); pHi.destroy();
});

cfg.setSeed(777);
terrain.initTerrain(777);                 // il terreno segue il seed (come nell'app):
                                          // spawn e load devono condividere lo stesso mondo
resetSim();                              // mondo popolato per i test successivi (persistence)

/* ---------- 5. persistence round-trip ---------- */
console.log('persistence.js');
const { saveState, loadState, hasSaved } = await import(pathToFileURL(path.join(root, 'js/persistence.js')).href);
ok('save/load round-trip', () => {
  assert.ok(hasSaved() === false || typeof hasSaved() === 'boolean');
  const np = preyCells.length, nd = decCells.length, ns = scavCells.length, nf = foodList.length;
  const seedBefore = cfg.getSeed();
  saveState();
  assert.ok(hasSaved(), 'dopo save deve esserci un salvataggio');
  // corrompiamo le popolazioni e ricarichiamo
  preyCells.length = 0; decCells.length = 0; scavCells.length = 0; foodList.length = 0;
  assert.ok(loadState() === true, 'loadState deve ritornare true');
  assert.strictEqual(preyCells.length, np);
  assert.strictEqual(decCells.length, nd);
  assert.strictEqual(scavCells.length, ns);
  assert.strictEqual(foodList.length, nf);
  assert.strictEqual(cfg.getSeed(), seedBefore);
});
ok('save/load conserva lo stato RNG', () => {
  const s0 = cfg.getRngState();
  saveState();
  cfg.setSeed(5); cfg.rng();              // seed e flusso disturbati
  assert.strictEqual(loadState(), true);
  assert.strictEqual(cfg.getRngState(), s0);
});
ok('loadState su formato corrotto ritorna false senza lanciare', () => {
  globalThis.localStorage.setItem('bioma3d.save.v1', '{corrotto!!!');
  assert.strictEqual(loadState(), false);
  globalThis.localStorage.setItem('bioma3d.save.v1', JSON.stringify({ foo: 1 }));
  assert.strictEqual(loadState(), false);
  globalThis.localStorage.removeItem('bioma3d.save.v1');
  assert.strictEqual(loadState(), false);
});
ok('save di una versione precedente (senza v o v<8) viene scartato', () => {
  saveState();
  const key = 'bioma3d.save.v1';
  const raw = JSON.parse(globalThis.localStorage.getItem(key));
  assert.strictEqual(raw.v, 8, 'il save deve portare v:8');
  delete raw.v;
  globalThis.localStorage.setItem(key, JSON.stringify(raw));
  assert.strictEqual(loadState(), false, 'save senza v deve essere scartato (terreno vecchio)');
  raw.v = 6;
  globalThis.localStorage.setItem(key, JSON.stringify(raw));
  assert.strictEqual(loadState(), false, 'save v6 deve essere scartato (pre-issue #10: celle senza età)');
  raw.v = 7;
  globalThis.localStorage.setItem(key, JSON.stringify(raw));
  assert.strictEqual(loadState(), false, 'save v7 deve essere scartato (pre-issue #11: celle senza sete)');
  globalThis.localStorage.removeItem(key);
});
ok('load scarta cibo/carcasse finite sott\'acqua nel terreno rigenerato (issue #8)', () => {
  // il load ri-inizializza il terreno dal seed del save (777): un save vecchio
  // può avere cibo/carcasse dove il NUOVO mondo è acqua — irraggiungibili.
  terrain.initTerrain(777);
  let wet = null, dry = null;
  for (let i = 0; i < 6000 && !(wet && dry); i++) {
    const x = (cfg.rng() * 2 - 1) * cfg.WORLD * 0.8, z = (cfg.rng() * 2 - 1) * cfg.WORLD * 0.8;
    const h = terrain.heightAt(x, z);
    if (!wet && h <= cfg.WATER_Y + 0.3) wet = { x, z };
    if (!dry && h >= cfg.WATER_Y + 1) dry = { x, z };
  }
  assert.ok(wet && dry, 'mondo 777: servono un punto sommerso e uno emerso');
  saveState();
  const key = 'bioma3d.save.v1';
  const raw = JSON.parse(globalThis.localStorage.getItem(key));
  raw.food.push({ x: wet.x, z: wet.z });
  raw.carc.push({ x: wet.x, z: wet.z, life: 1, hue: 40 });
  raw.food.push({ x: dry.x, z: dry.z });            // controllo positivo: su terra entra
  globalThis.localStorage.setItem(key, JSON.stringify(raw));
  assert.strictEqual(loadState(), true);
  assert.ok(!foodList.some(f => f.x === wet.x && f.z === wet.z), 'cibo sommerso non scartato');
  assert.ok(!carcasses.some(k => k.x === wet.x && k.z === wet.z), 'carcassa sommersa non scartata');
  assert.ok(foodList.some(f => f.x === dry.x && f.z === dry.z), 'cibo emerso scartato per errore');
});
ok('resistenza: round-trip di persistenza del tratto (issue #6)', () => {
  clearWorld();
  const c = new Cell(0, 0, 'prey', { speed: 20, size: 2, sense: 50, eff: 1.2, hue: 160, res: 0.37 });
  preyCells.push(c);
  saveState();
  preyCells.length = 0;                   // corrompiamo e ricarichiamo
  assert.strictEqual(loadState(), true);
  assert.strictEqual(preyCells.length, 1);
  assert.ok(Math.abs(preyCells[0].t.res - 0.37) < 1e-12, 'res deve sopravvivere al round-trip: ' + preyCells[0].t.res);
  clearWorld(); seed();
});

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

/* ---------- 7. Sfida: js/scenarios.js (issue #13) ---------- */
console.log('scenarios.js (scenario + modello di stato)');
const { SCENARIOS, scenarioById, defaultCalibration, clampCalibration,
  createGame, setCalibration, startRun, pushSample, endRun, resetGame } =
  await import(pathToFileURL(path.join(root, 'js/scenarios.js')).href);

ok('scenarios: >= 3 definitivi, id univoci, specie sottosetto canonico in ordine', () => {
  assert.ok(SCENARIOS.length >= 3, 'almeno 3 scenario');
  const ids = new Set(SCENARIOS.map(s => s.id));
  assert.strictEqual(ids.size, SCENARIOS.length, 'id univoci');
  for (const s of SCENARIOS) {
    assert.ok(s.seed >= 1 && Number.isFinite(s.seed), s.id + ': seed');
    assert.ok(s.durata > 0 && s.stagioni > 0, s.id + ': durate');
    let prev = -1;
    for (const sp of s.specie) {
      const i = HARMONY_SPECIES.indexOf(sp);
      assert.ok(i > prev, s.id + ': specie in ordine canonico (' + sp + ')');
      prev = i;
    }
  }
});
ok('scenarios: modificatori — pesi finiti e >= 0', () => {
  for (const s of SCENARIOS)
    for (const [k, w] of Object.entries(s.modificatori))
      assert.ok(Number.isFinite(w) && w >= 0, `${s.id}.${k} = ${w}`);
});
ok('scenarios: tarabili coerenti (min <= def <= max, step > 0)', () => {
  for (const s of SCENARIOS)
    for (const [k, t] of Object.entries(s.tarabili)) {
      assert.ok(Number.isFinite(t.min) && Number.isFinite(t.max) && Number.isFinite(t.def), `${s.id}.${k}: range`);
      assert.ok(t.min <= t.def && t.def <= t.max, `${s.id}.${k}: def fuori range`);
      assert.ok(t.step > 0, `${s.id}.${k}: step`);
    }
});
ok('scenarios: difficoltà progressiva (specie, urti, durata)', () => {
  const [a, b, c] = SCENARIOS;
  assert.ok(a.specie.length < b.specie.length && b.specie.length < c.specie.length, 'specie 2<3<4');
  const w = s => Object.values(s.modificatori).reduce((x, y) => x + y, 0);
  assert.ok(w(a) < w(b) && w(b) < w(c), `urti ${w(a)}<${w(b)}<${w(c)}`);
  assert.ok(a.durata < b.durata && b.durata < c.durata, 'durate crescenti');
});
ok('scenarios: scenarioById + defaultCalibration', () => {
  assert.strictEqual(scenarioById('prativa').id, 'prativa');
  assert.strictEqual(scenarioById('nope'), null);
  const cal = defaultCalibration(SCENARIOS[0]);
  for (const [k, t] of Object.entries(SCENARIOS[0].tarabili))
    assert.strictEqual(cal[k], t.def, k);
});
ok('scenarios: clampCalibration limita ai range + fallback difensivo', () => {
  const s = SCENARIOS[2];
  const cal = clampCalibration(s, { prey0: 99999, food: -5, immigrazione: NaN, capPrey: 100 });
  assert.strictEqual(cal.prey0, s.tarabili.prey0.max, 'clamp al max');
  assert.strictEqual(cal.food, s.tarabili.food.min, 'clamp al min');
  assert.strictEqual(cal.immigrazione, s.tarabili.immigrazione.def, 'NaN -> def');
  assert.strictEqual(cal.capPrey, s.tarabili.capPrey.min, 'clamp al min');
});
ok('scenarios: createGame valida l\'id', () => {
  assert.throws(() => createGame('nope'));
  const g = createGame('prativa');
  assert.strictEqual(g.phase, 'setup');
  assert.strictEqual(g.samples.length, 0);
  assert.strictEqual(g.score, null);
});
ok('scenarios: transizioni setup -> running -> ended + punteggio', () => {
  const g = createGame('prativa');
  assert.throws(() => endRun(g), 'endRun fuori da running');
  startRun(g);
  assert.strictEqual(g.phase, 'running');
  assert.throws(() => startRun(g), 'doppio start');
  for (let i = 0; i < 60; i++)
    pushSample(g, { t: i, prey: 800 + (i % 7) * 5, pred: 16 + (i % 3), dec: 40, scav: 20, starved: 0, thirsty: 0 });
  endRun(g);
  assert.strictEqual(g.phase, 'ended');
  assert.strictEqual(g.score.vivo, true);
  assert.ok(g.score.harmony.totale > 90, 'storico sano: ' + g.score.harmony.totale);
});
ok('scenarios: Prativa valuta solo le specie attive (dec/scav=0 non falliscono)', () => {
  const g = createGame('prativa');
  startRun(g);
  for (let i = 0; i < 60; i++) pushSample(g, { t: i, prey: 500, pred: 16, dec: 0, scav: 0 });
  endRun(g);
  assert.strictEqual(g.score.vivo, true, 'prativa non esige decompositori/necrofagi');
});
ok('scenarios: resetGame mantiene seed+taratura, azzera storico/score', () => {
  const g = createGame('bosco');
  setCalibration(g, { food: 45 });
  startRun(g);
  pushSample(g, { t: 0, prey: 100, pred: 10 });
  endRun(g);
  resetGame(g);
  assert.strictEqual(g.phase, 'setup');
  assert.strictEqual(g.samples.length, 0);
  assert.strictEqual(g.score, null);
  assert.strictEqual(g.calibration.food, 45, 'retry: stessa taratura');
  assert.strictEqual(g.scenario.seed, 42, 'retry: stesso seed');
});
ok('scenarios: pushSample fuori da running ignorato in silenzio', () => {
  const g = createGame('prativa');
  pushSample(g, { t: 0, prey: 1 });
  assert.strictEqual(g.samples.length, 0);
});

/* ---------- 8. Sfida: calibrationOverrides — taratura -> override CFG (issue #14) ----------
   La funzione è pura (nessuna mutazione di CFG/base): il chiamante browser
   (sfida.js) ripristina i default vergini e applica gli override con pathSet. */
console.log('scenarios.js calibrationOverrides');
const { calibrationOverrides } =
  await import(pathToFileURL(path.join(root, 'js/scenarios.js')).href);

ok('overrides: Prativa — food/capPrey diretti, fuoco ed epidemia azzerati, siccità ×0.5', () => {
  const s = scenarioById('prativa');
  const cal = defaultCalibration(s);
  const ov = calibrationOverrides(s, cal, cfg.CFG);
  const get = p => ov.find(o => o.path === p);
  assert.strictEqual(get('foodPerSec').value, cal.food, 'food -> foodPerSec');
  assert.strictEqual(get('caps.prey').value, cal.capPrey, 'capPrey -> caps.prey');
  assert.strictEqual(get('fire.chance').value, cfg.CFG.fire.chance * 0, 'fuoco ×0');
  assert.strictEqual(get('disease.chance').value, 0, 'epidemia ×0');
  for (let i = 0; i < 4; i++)
    assert.strictEqual(get(`weather.weights[${i}].drought`).value,
      cfg.CFG.weather.weights[i].drought * 0.5, `siccità ×0.5 [${i}]`);
  assert.ok(!get('respawnPreyRate'), 'prativa non ha immigrazione tarabile');
  assert.ok(!get('maxFood'), 'prativa non ha maxfood tarabile');
});
ok('overrides: Tempesta — immigrazione moltiplica tutti i rate, base letta da CFG', () => {
  const base = {
    respawnPreyRate: 2, respawnDecRate: 3, respawnScavRate: 4, respawnPredRate: 5,
    fire: { chance: 0.1 }, disease: { chance: 0.2 },
    weather: { weights: [{ drought: 1 }, { drought: 2 }, { drought: 3 }, { drought: 4 }] },
  };
  const s = scenarioById('tempesta');
  const cal = { ...defaultCalibration(s), immigrazione: 1.5 };
  const ov = calibrationOverrides(s, cal, base);
  const get = p => ov.find(o => o.path === p);
  const near = (p, want) => assert.ok(Math.abs(get(p).value - want) < 1e-9, `${p}: ${get(p).value} ≈ ${want}`);
  near('respawnPreyRate', 3);            // ×1.5
  near('respawnDecRate', 4.5);
  near('respawnScavRate', 6);
  near('respawnPredRate', 7.5);
  near('fire.chance', 0.15);             // ×1.5
  near('disease.chance', 0.24);          // ×1.2
  near('weather.weights[2].drought', 6); // ×2
  assert.strictEqual(get('maxFood').value, cal.maxfood, 'maxfood -> maxFood');
  assert.strictEqual(get('foodPerSec').value, cal.food, 'food -> foodPerSec');
});
ok('overrides: funzione pura — base e taratura non mutati', () => {
  const s = scenarioById('bosco');
  const cal = defaultCalibration(s);
  const base = JSON.parse(JSON.stringify(cfg.CFG));
  const before = JSON.stringify(cal);
  calibrationOverrides(s, cal, base);
  assert.strictEqual(JSON.stringify(cal), before, 'cal immutata');
  assert.deepStrictEqual(base, JSON.parse(JSON.stringify(cfg.CFG)), 'base immutata (è una copia)');
});
ok('overrides: capPrey non oltrepassa mai MAX_PREY (vincolo mesh views.js)', () => {
  for (const s of SCENARIOS)
    assert.ok(s.tarabili.capPrey.max <= cfg.MAX_PREY, s.id + ': capPrey.max');
});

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

console.log('\n' + pass + ' test superati' + (process.exitCode ? ' (alcuni FALLITI)' : ' — tutto verde'));
