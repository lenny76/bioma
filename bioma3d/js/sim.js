// Logica di simulazione: tempo, tempeste, cellule, migrazioni, statistiche tratti
import { CFG, rand, rng, TAU, DAY_LEN, SEASON_LEN, clamp, getSeed, setSeed } from './config.js';
import { ST, preyCells, predCells, decCells, foodList, carcasses } from './state.js';
import { spawnFoodIfNeeded, updateCarcasses, dropCarcass, seed, spawnOnLand, Cell } from './entities.js';
import { gridPrey, gridPred, gridFood, gridCarc } from './grid.js';

/* meteo variabile (dinamica ambientale): un evento storm/drought/rain/heat con
   durata ed effetti da CFG.weather.types. Il tipo è pesato dalla stagione.
   ST.storm resta il campo "evento attivo" — compat save: un save vecchio senza
   `type` viene interpretato come 'storm' (vedi loadDisk/persistence). */
function pickWeatherType() {
  const w = CFG.weather.weights[ST.seasonIdx] || CFG.weather.weights[0];
  let total = 0;
  for (const k in w) total += w[k];
  let r = rng() * total;
  for (const k in w) { r -= w[k]; if (r <= 0) return k; }
  return 'storm';
}
export function startStorm(type) {
  if (ST.storm) return;
  const t = type || pickWeatherType();
  ST.storm = { type: t, t: 0, dur: rand(CFG.weather.min, CFG.weather.max), wind: rand(0, TAU) };
  ST.storms++;
}
/* effetti dell'evento attivo (neutri se sereno) — consumati da entities/scene/ui */
export function weatherFx() {
  const s = ST.storm;
  if (!s) return { food: 1, decay: 1, speed: 1, wind: 0, rain: 0, sky: 0 };
  return CFG.weather.types[s.type] || CFG.weather.types.storm;
}
function updateWeather(dt) {
  const s = ST.storm;
  if (s) {
    s.t += dt;
    if (s.type === 'storm' || s.type === 'rain') s.wind += dt * 0.3;
    if (s.t >= s.dur) ST.storm = null;
  } else if (rng() < CFG.weather.chance * dt) {
    startStorm();
  }
}

/* Stagioni: avanzate dal tempo di simulazione (modello, non view).
   La view (applySeasons in scene.js) si limita a consumare ST.seasonIdx/seasonBlend. */
export function updateSeason() {
  const yearT = ST.simT / SEASON_LEN;
  const idx = Math.floor(yearT) % 4;
  const frac = yearT - Math.floor(yearT);
  const transStart = 1 - 6 / SEASON_LEN;
  if (idx !== ST.seasonIdx || (frac > transStart && ST.seasonBlend < 1)) {
    ST.seasonIdx = idx;
    ST.seasonBlend = frac > transStart ? clamp((frac - transStart) / (1 - transStart), 0, 1) : 1;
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
  updateSeason();          // prima di updateWeather: il meteo pesa il tipo sulla stagione
  updateWeather(dt);
  // griglia spaziale ricostruita una volta per tick (entita' mutate sopra)
  gridPrey.rebuild(preyCells);
  gridPred.rebuild(predCells);
  gridFood.rebuild(foodList);
  gridCarc.rebuild(carcasses);
  spawnFoodIfNeeded(dt);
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
}

/* reset centralizzato: stato iniziale + risemina con il seed corrente.
   La UI deve chiamare questa funzione al posto di seed(). */
export function resetSim() {
  ST.simT = DAY_LEN * 0.15;
  ST.night = 0;
  ST.seasonIdx = 0; ST.seasonBlend = 1;
  ST.storm = null;
  ST.seed = getSeed();
  setSeed(ST.seed);          // MAJOR-2: risemina davvero il flusso mulberry32,
                             // altrimenti il seed mostrato non riproduce la run
  avgAcc = 0;
  seed();                    // clearWorld + spawn iniziali (azzera contatori e popHistory)
  updateAverages();
}
