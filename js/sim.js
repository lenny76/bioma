// Logica di simulazione: tempo, tempeste, cellule, migrazioni, statistiche tratti
import { WORLD, CFG, rand, rng, TAU, DAY_LEN, SEASON_LEN, clamp, getSeed, setSeed } from './config.js';
import { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses } from './state.js';
import { spawnFoodIfNeeded, updateCarcasses, dropCarcass, seed, spawnOnLand, spawnNearFood, Cell } from './entities.js';
import { gridPrey, gridPred, gridFood, gridCarc } from './grid.js';
import { pushFx } from './fx.js';
import { resetEvolution } from './evolve.js';
import { updateVegField, drainOvergraze, resetVegField } from './veg.js';
import { chronLog, chronSeason, chronSpecies, chronWeatherStart, chronWeatherEnd,
  chronFireStart, chronFireEnd, chronOutbreak, chronReset, chronWeatherSoon, chronOvergrazed,
  chronCascade } from './chronicle.js';

/* meteo variabile (dinamica ambientale): un evento storm/drought/rain/heat con
   durata ed effetti da CFG.weather.types. Il tipo è pesato dalla stagione.
   ST.storm resta il campo "evento attivo" — compat save: un save vecchio senza
   `type` viene interpretato come 'storm' (vedi loadDisk/persistence).
   #22: i tipi con rain > 0 (storm/rain) sono LOCALIZZATI su una cella
   temporalesca {x,z,r} (cfr. CFG.weather.cellRadius): centro e raggio derivano
   in modo deterministico da seed/tempo/vento SENZA consumare RNG di
   simulazione; siccità/ondata (rain = 0) restano eventi globali (niente x/z/r).
   Il prossimo evento è PROGRAMMATO (telegraph): da sereni ST.wxNext = { at,
   type, soon } porta in calendario tipo + istante (gap estratto una volta,
   media ≈ la vecchia Bernoulli 0.024/s); `soon` marca il preannunzio in
   cronaca (una volta per evento). La vecchia Bernoulli per tick è eliminata:
   il mondo "preannuncia" il meteo invece di sorteggiarlo a ogni tick. */
/* #22: hash intero deterministico (zero RNG): mappa un intero in [0,1). */
function hash01(a) {
  a = a >>> 0;
  a ^= a >>> 16; a = Math.imul(a, 0x85EBCA6B);
  a ^= a >>> 13; a = Math.imul(a, 0xC2B2AE35);
  a ^= a >>> 16;
  return (a >>> 0) / 4294967296;
}
function pickWeatherType() {
  const w = CFG.weather.weights[ST.seasonIdx] || CFG.weather.weights[0];
  let total = 0;
  for (const k in w) total += w[k];
  let r = rng() * total;
  for (const k in w) { r -= w[k]; if (r <= 0) return k; }
  return 'storm';
}
function scheduleWeather() {
  ST.wxNext = { at: ST.simT + rand(CFG.weather.gapMin, CFG.weather.gapMax), type: pickWeatherType(), soon: false };
}
export function startStorm(type) {
  if (ST.storm) return;
  const t = type || pickWeatherType();
  ST.storm = { type: t, t: 0, dur: rand(CFG.weather.min, CFG.weather.max), wind: rand(0, TAU) };
  // #22: localizzazione per i tipi con pioggia. NIENTE rng()/rand() qui: il
  // flusso deterministico della simulazione deve restare identico. Centro in
  // [-WORLD*0.65, WORLD*0.65] da hash di seed/simT/vento/contatore eventi.
  const wt = CFG.weather.types[t] || CFG.weather.types.storm;
  if (wt.rain > 0) {
    const s = ST.storm;
    const span = WORLD * 0.65;
    const key = ((ST.seed >>> 0) ^ Math.imul(ST.storms + 1, 0x9E3779B1) ^
      (Math.round(ST.simT * 1000) | 0) ^ Math.imul(Math.round(s.wind * 1000) | 0, 0x27D4EB2D)) | 0;
    s.x = (hash01(key ^ 0x1B873593) * 2 - 1) * span;
    s.z = (hash01(key ^ 0x7F4A7C15) * 2 - 1) * span;
    s.r = CFG.weather.cellRadius;
  }
  ST.storms++;
  ST.wxNext = null;                  // l'evento (manuale o programmato) consuma il calendario
  chronWeatherStart(t);              // cronaca: evento degno di nota
}
function updateWeather(dt) {
  const s = ST.storm;
  if (s) {
    s.t += dt;
    if (s.type === 'storm' || s.type === 'rain') s.wind += dt * 0.3;
    if (s.t >= s.dur) { chronWeatherEnd(s.type); ST.storm = null; scheduleWeather(); }
  } else {
    if (!ST.wxNext) scheduleWeather();   // compat: mondo/save senza calendario -> si riprogramma
    const n = ST.wxNext;
    const left = n.at - ST.simT;
    if (left <= CFG.weather.telegraph && !n.soon) { n.soon = true; chronWeatherSoon(n.type); }
    if (left <= 0) startStorm(n.type);   // l'evento parte col tipo in calendario
  }
}

/* Memoria climatica (conseguenze durature): pioggia/temporale accumulano
   umidita' (rainMem), siccita'/ondata accumulano aridita' (droughtMem); i due
   si azzerano a vicenda e decadono in decine di secondi (~1 giorno simulato).
   Effetti su vegetazione/cibo (veg.js, entities.js) e resa visiva del suolo. */
function updateClimate(dt) {
  const C = CFG.climate;
  const s = ST.storm;
  if (s) {
    const wt = CFG.weather.types[s.type] || CFG.weather.types.storm;
    if (wt.rain > 0) {
      ST.rainMem = Math.min(1, ST.rainMem + dt * C.wetGain * wt.rain);
      ST.droughtMem = Math.max(0, ST.droughtMem - dt * C.reset);
    }
    if (s.type === 'drought' || s.type === 'heat') {
      ST.droughtMem = Math.min(1, ST.droughtMem + dt * C.dryGain * (s.type === 'drought' ? 1 : 0.6));
      ST.rainMem = Math.max(0, ST.rainMem - dt * C.reset);
    }
  }
  ST.rainMem = Math.max(0, ST.rainMem - dt * C.wetDecay);
  ST.droughtMem = Math.max(0, ST.droughtMem - dt * C.dryDecay);
}

/* fuoco (dinamica ambientale spaziale): disturbo localizzato in un punto, più
   probabile in estate e durante siccità/ondata. Abbassa l'energia delle celle nel
   raggio e consuma cibo; le morti (tick successivo) lasciano carcasse -> i
   decompositori ne beneficiano. ST.fire = {x,z,r,t,dur}. */
export function startFire() {
  if (ST.fire) return;
  const p = spawnOnLand();
  ST.fire = { x: p.x, z: p.z, r: CFG.fire.radius, t: 0, dur: rand(CFG.fire.min, CFG.fire.max) };
  ST.fires++;
  chronFireStart(p.x, p.z);
}
function fireChanceNow() {
  let c = CFG.fire.chance;
  if (ST.seasonIdx === 1) c *= 1.5;                                  // estate
  const s = ST.storm;
  if (s && (s.type === 'drought' || s.type === 'heat')) c *= 2;      // siccità/ondata
  return c;
}
function updateFire(dt) {
  const f = ST.fire;
  if (f) {
    f.t += dt;
    if (f.t >= f.dur) { chronFireEnd(); ST.fire = null; fireCarcassCheck = true; }
  } else if (rng() < fireChanceNow() * dt) {
    startFire();
  }
}
/* Danno nel raggio: chiamato PRIMA del tick delle celle, cosi' una cellula che
   scende a <=0 muore nello stesso tick (il tick verifica energy<=0) e la carcassa
   viene depositata dal loop morte. Brucia anche una frazione di cibo nel raggio. */
function applyFireDamage(dt) {
  const f = ST.fire;
  if (!f) return;
  const r2 = f.r * f.r;
  const burn = c => {
    const dx = c.x - f.x, dz = c.z - f.z;
    if (dx * dx + dz * dz < r2) c.energy -= CFG.fire.burnDps * dt;
  };
  for (const c of preyCells) burn(c);
  for (const c of predCells) burn(c);
  for (const c of decCells) burn(c);
  for (const c of scavCells) burn(c);
  const burnP = CFG.fire.foodBurnPerSec * dt;          // prob di consumo per cibo nel raggio
  for (let i = foodList.length - 1; i >= 0; i--) {
    const fo = foodList[i];
    const dx = fo.x - f.x, dz = fo.z - f.z;
    if (dx * dx + dz * dz < r2 && rng() < burnP) { fo.destroy(); foodList.splice(i, 1); }
  }
}

/* malattie (dinamica ambientale): un focolaio (epicentro su terra) infetta poche
   celle di prede/predatori; il contagio poi si propaga cellula-a-cellula nel tick
   (entities.js). Stesso bias stagionale del fuoco: più probabile in estate e
   durante siccità/ondata. Nessun contatore cumulativo: l'infezione vive nella
   cellula (c.inf, persistito come `i`). */
export function startOutbreak() {
  outbreakResBefore = meanResistance();      // per la cronaca della selezione post-epidemia
  const p = spawnOnLand();
  const r2 = CFG.disease.seedRadius * CFG.disease.seedRadius;
  let n = 0;
  const infectNear = list => {
    // issue #6: l'epicentro colpisce i più fragili — i candidati entro il raggio
    // sono ordinati per resistenza crescente (deterministico, zero RNG: il flusso
    // di contagio non cambia; la selezione agisce solo SU quali celle seeds).
    const cand = [];
    for (const c of list) {
      if (c.inf > 0) continue;
      const dx = c.x - p.x, dz = c.z - p.z;
      if (dx * dx + dz * dz < r2) cand.push(c);
    }
    cand.sort((a, b) => a.t.res - b.t.res);
    for (const c of cand) {
      if (n >= CFG.disease.seedCount) return;
      c.inf = rand(CFG.disease.durMin, CFG.disease.durMax);
      n++;
      pushFx('flash', { x: c.x, z: c.z, hue: 95, kind: 'infect' });
    }
  };
  infectNear(preyCells);
  infectNear(predCells);
  chronOutbreak(p.x, p.z);
}
function diseaseChanceNow() {
  let c = CFG.disease.chance;
  if (ST.seasonIdx === 1) c *= 1.5;                                  // estate
  const s = ST.storm;
  if (s && (s.type === 'drought' || s.type === 'heat')) c *= 2;      // siccità/ondata
  return c;
}
function updateDisease(dt) {
  if (rng() < diseaseChanceNow() * dt) startOutbreak();
}

/* Stagioni: avanzate dal tempo di simulazione (modello, non view).
   La view (applySeasons in scene.js) si limita a consumare ST.seasonIdx/seasonBlend. */
export function updateSeason() {
  const yearT = ST.simT / SEASON_LEN;
  const idx = Math.floor(yearT) % 4;
  const frac = yearT - Math.floor(yearT);
  const transStart = 1 - 6 / SEASON_LEN;
  if (idx !== ST.seasonIdx || (frac > transStart && ST.seasonBlend < 1)) {
    if (idx !== ST.seasonIdx) chronSeason(idx);   // cronaca: cambio di stagione
    ST.seasonIdx = idx;
    ST.seasonBlend = frac > transStart ? clamp((frac - transStart) / (1 - transStart), 0, 1) : 1;
  }
}

/* medie dei tratti per tipo: ricalcolate ogni ~1s (consumate dalla UI) */
let avgAcc = 0;
// eventi a catena (stato effimero di osservazione per la cronaca)
let outbreakResBefore = null;
let fireCarcassCheck = false;
let bloomWas = false, droughtWas = false;
function meanResistance() {
  let s = 0, n = 0;
  for (const c of preyCells) { s += c.t.res || 0; n++; }
  for (const c of predCells) { s += c.t.res || 0; n++; }
  return n ? s / n : 0;
}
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
  a.preyRes = mean(preyCells, 'res');     // issue #6: media resistenza (HUD/dashboard)
  a.predSpeed = mean(predCells, 'speed');
  a.predEff = mean(predCells, 'eff');
  a.predRes = mean(predCells, 'res');
  a.decSpeed = mean(decCells, 'speed');
  a.scavSpeed = mean(scavCells, 'speed');
  // tratti comportamentali (medie per la UI)
  a.preyTim = mean(preyCells, 'tim');
  a.preyHerd = mean(preyCells, 'herd');
  a.predAgg = mean(predCells, 'agg');
  a.predTerr = mean(predCells, 'terr');
}

/* cronaca overgrazing: il pascolo marca gli attraversamenti in discesa della
   soglia (veg.js); la voce 🐾 esce al massimo una volta ogni chronCooldown —
   i branchi pascolano in continuazione, il registro no. */
let overgrazeAcc = 0;
function updateGrazingChronicle(dt) {
  overgrazeAcc -= dt;
  if (drainOvergraze()) {
    if (overgrazeAcc <= 0) { chronOvergrazed(); overgrazeAcc = CFG.eco.chronCooldown; }
  }
}

export function sim(dt) {
  ST.simT += dt;
  updateSeason();          // prima di updateWeather: il meteo pesa il tipo sulla stagione
  updateWeather(dt);
  updateClimate(dt);       // memoria climatica: conseguenze durature di pioggia/siccita'
  updateFire(dt);
  updateDisease(dt);
  updateVegField(dt);      // feedback ecosistema: rigenerazione verso la densità base
  updateGrazingChronicle(dt);
  // griglia spaziale ricostruita una volta per tick (entita' mutate sopra)
  gridPrey.rebuild(preyCells);
  gridPred.rebuild(predCells);
  gridFood.rebuild(foodList);
  gridCarc.rebuild(carcasses);
  spawnFoodIfNeeded(dt);
  updateCarcasses(dt);
  applyFireDamage(dt);     // prima del tick: le celle bruciate muoiono nello stesso tick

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
  // i necrofagi sono animali: anche morti lasciano una carcassa (come prede/predatori)
  for (let i = scavCells.length - 1; i >= 0; i--) {
    const c = scavCells[i];
    c.tick(dt);
    if (c.dead) { dropCarcass(c); c.destroy(); scavCells.splice(i, 1); }
  }

  // immigrazioni: prey quasi estinte (accanto al cibo per non morire al rientro),
  // decompositori solo se c'è cibo morto. ST.immigrazione: valvola live della
  // Sfida (issue #15, comando 'immigrazione' in host.js) — moltiplicatore su
  // tutti i rate (1 = invariato; il resetSim la riporta a 1).
  const imm = ST.immigrazione;
  if (preyCells.length < CFG.respawnPreyBelow && rng() < dt * CFG.respawnPreyRate * imm) {
    const p = spawnNearFood();
    preyCells.push(new Cell(p.x, p.z, 'prey'));
  }
  if (decCells.length < CFG.respawnDecBelow && rng() < dt * CFG.respawnDecRate * imm && carcasses.length > 0) {
    const p = spawnOnLand();
    decCells.push(new Cell(p.x, p.z, 'dec'));
  }
  // necrofagi: immigrazione solo se c'è carcassa da mangiare (altrimenti morirebbero subito)
  if (scavCells.length < CFG.respawnScavBelow && rng() < dt * CFG.respawnScavRate * imm && carcasses.length > 0) {
    const p = spawnOnLand();
    scavCells.push(new Cell(p.x, p.z, 'scav'));
  }
  // valvola predatori: senza respawn l'estinzione è permanente (gate pred>=1 fallisce
  // su ogni seed). Immigrano solo se le prede sono sopra soglia — altrimenti
  // arriverebbero a morire di fame e trascinerebbero le prede al floor.
  if (predCells.length < CFG.respawnPredBelow && preyCells.length > CFG.predImmigrantPrey && rng() < dt * CFG.respawnPredRate * imm) {
    const p = spawnNearFood();
    predCells.push(new Cell(p.x, p.z, 'pred'));
  }
  // eventi a catena (voci di cronaca non major, con isteresi/una volta per evento)
  if (fireCarcassCheck) {
    fireCarcassCheck = false;
    if (carcasses.length >= CFG.chain.fireCarcasses) {
      chronCascade("Cascata ecologica: dopo il fuoco i necrofagi banchettano sulle carcasse");
    }
  }
  if (outbreakResBefore !== null) {
    let anyInf = false;
    for (const c of preyCells) if (c.inf > 0) { anyInf = true; break; }
    if (!anyInf) for (const c of predCells) if (c.inf > 0) { anyInf = true; break; }
    if (!anyInf) {
      const nowRes = meanResistance();
      if (nowRes > outbreakResBefore + 0.004) {
        chronCascade("Cascata evolutiva: dopo l'epidemia la resistenza media sale");
      }
      outbreakResBefore = null;
    }
  }
  if (!bloomWas && ST.rainMem >= CFG.chain.bloomAt) {
    bloomWas = true;
    chronCascade("Cascata: la pioggia risveglia la vegetazione, più erba e cibo");
  } else if (bloomWas && ST.rainMem < CFG.chain.bloomAt * 0.6) bloomWas = false;
  if (!droughtWas && ST.droughtMem >= CFG.chain.droughtAt) {
    droughtWas = true;
    chronCascade("Cascata: la siccità inaridisce il suolo, l'erba si ritira");
  } else if (droughtWas && ST.droughtMem < CFG.chain.droughtAt * 0.6) droughtWas = false;
  // medie tratti ogni ~1s di simulazione
  avgAcc += dt;
  if (avgAcc >= 1) { avgAcc = 0; updateAverages(); }
  // cronaca: estinzioni/ritorni delle specie (transizioni, non conteggi)
  chronSpecies({ prey: preyCells.length, pred: predCells.length, dec: decCells.length, scav: scavCells.length });
}

/* reset centralizzato: stato iniziale + risemina con il seed corrente.
   La UI deve chiamare questa funzione al posto di seed(). */
export function resetSim() {
  ST.simT = DAY_LEN * 0.15;
  ST.night = 0;
  ST.seasonIdx = 0; ST.seasonBlend = 1;
  ST.storm = null;
  ST.wxNext = null;        // il reset riprogramma il primo evento (sotto, dopo seed())
  ST.rainMem = 0; ST.droughtMem = 0;   // memoria climatica azzerata nel mondo nuovo
  outbreakResBefore = null; fireCarcassCheck = false; bloomWas = false; droughtWas = false;
  ST.fire = null;          // il fuoco è transiente: il reset lo estingue
  ST.immigrazione = 1;     // valvola Sfida (issue #15): mondo nuovo = valvola spenta
  ST.seed = getSeed();
  setSeed(ST.seed);          // MAJOR-2: risemina davvero il flusso mulberry32,
                             // altrimenti il seed mostrato non riproduce la run
  avgAcc = 0;
  overgrazeAcc = 0;
  resetEvolution();          // issue #7: la dashboard evolativa riparte pulita
  resetVegField();           // feedback ecosistema: vitalità riparte dalla densità base
  chronReset();              // cronaca effimera: il registro riparte con il mondo
  seed();                    // clearWorld + spawn iniziali (azzera contatori e popHistory)
  scheduleWeather();         // primo evento in calendario (dopo seed(): flusso dal seed)
  updateAverages();
  chronLog('🌍', 'Nuovo mondo — seed #' + ST.seed);
}
