// Logica di simulazione: tempo, tempeste, cellule, migrazioni, statistiche tratti
import { CFG, rand, rng, TAU, DAY_LEN, getSeed, setSeed } from './config.js';
import { ST, preyCells, predCells, decCells, foodList, carcasses } from './state.js';
import { spawnFoodIfNeeded, updateCarcasses, updateFlashes, dropCarcass, seed, spawnOnLand, Cell } from './entities.js';
import { applySeasons, applyDayNight } from './scene.js';
import { gridPrey, gridPred, gridFood, gridCarc } from './grid.js';

export function startStorm() {
  if (ST.storm) return;
  ST.storm = { t: 0, dur: rand(CFG.stormMin, CFG.stormMax), wind: rand(0, TAU) };
  ST.storms++;
}
function updateStorm(dt) {
  const s = ST.storm;
  if (s) {
    s.t += dt;
    s.wind += dt * 0.3;
    if (s.t >= s.dur) ST.storm = null;
  } else if (ST.seasonIdx === CFG.stormSeason) {
    if (rng() < CFG.stormChance * dt) startStorm();
  }
}

/* medie dei tratti per tipo: ricalcolate ogni ~1s (consumate dalla UI) */
let avgAcc = 0;
export function updateAverages() {
  const a = ST.avg;
  const mean = (list, key) => {
    if (!list.length) return 0;
    let s = 0;
    for (const c of list) s += c.t[key];
    return s / list.length;
  };
  a.preySpeed = mean(preyCells, 'speed');
  a.preyEff = mean(preyCells, 'eff');
  a.preySize = mean(preyCells, 'size');
  a.predSpeed = mean(predCells, 'speed');
  a.predEff = mean(predCells, 'eff');
  a.decSpeed = mean(decCells, 'speed');
}

export function sim(dt) {
  ST.simT += dt;
  updateStorm(dt);
  // griglia spaziale ricostruita una volta per tick (entita' mutate sopra)
  gridPrey.rebuild(preyCells);
  gridPred.rebuild(predCells);
  gridFood.rebuild(foodList);
  gridCarc.rebuild(carcasses);
  spawnFoodIfNeeded(dt);
  for (const f of foodList) f.update(dt);
  updateCarcasses(dt);

  for (let i = preyCells.length - 1; i >= 0; i--) {
    const c = preyCells[i];
    c.tick(dt);
    if (c.dead) { dropCarcass(c); c.destroy(); preyCells.splice(i, 1); }
  }
  for (let i = predCells.length - 1; i >= 0; i--) {
    const c = predCells[i];
    c.tick(dt);
    if (c.dead) { dropCarcass(c); c.destroy(); predCells.splice(i, 1); }
  }
  for (let i = decCells.length - 1; i >= 0; i--) {
    const c = decCells[i];
    c.tick(dt);
    if (c.dead) { c.destroy(); decCells.splice(i, 1); }
  }
  updateFlashes(dt);

  // immigrazioni: prey quasi estinte, decompositori solo se c'è cibo morto
  if (preyCells.length < CFG.respawnPreyBelow && rng() < dt * CFG.respawnPreyRate) {
    const p = spawnOnLand();
    preyCells.push(new Cell(p.x, p.z, 'prey'));
  }
  if (decCells.length < CFG.respawnDecBelow && rng() < dt * CFG.respawnDecRate && carcasses.length > 0) {
    const p = spawnOnLand();
    decCells.push(new Cell(p.x, p.z, 'dec'));
  }
  // medie tratti ogni ~1s di simulazione
  avgAcc += dt;
  if (avgAcc >= 1) { avgAcc = 0; updateAverages(); }
  applySeasons();
  applyDayNight();
}

/* reset centralizzato: stato iniziale + risemina con il seed corrente.
   La UI deve chiamare questa funzione al posto di seed(). */
export function resetSim() {
  ST.simT = DAY_LEN * 0.15;
  ST.night = 0;
  ST.seasonIdx = 0; ST.seasonBlend = 1; ST.seasonTrans = false;
  ST.storm = null;
  ST.seed = getSeed();
  setSeed(ST.seed);          // MAJOR-2: risemina davvero il flusso mulberry32,
                             // altrimenti il seed mostrato non riproduce la run
  avgAcc = 0;
  seed();                    // clearWorld + spawn iniziali (azzera contatori e popHistory)
  updateAverages();
}
