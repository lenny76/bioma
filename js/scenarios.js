// Sfida (issue #13): scenario di gioco + modello di stato — modulo PURO/headless.
// Importa solo config.js + harmony.js (nessun ciclo con entities/sim/state):
// deterministico e testabile nello smoke. L'applicazione REALE delle tarature
// alla sim (override CFG + spawn/poda dei gruppi) vive nello Step 4 (host.js);
// qui ci sono solo DATI (SCENARIOS) e TRANSIZIONI di fase.
//
// Semantica dei modificatori (pesi moltiplicativi, applicati in Step 4):
//   fuoco:    CFG.fire.chance × w                 (0 = nessun fuoco)
//   epidemia: CFG.disease.chance × w              (0 = nessun focolaio)
//   siccita:  CFG.weather.weights[i].drought × w  (0 = nessuna siccita)
// Semantica di "immigrazione" (tarabile): moltiplicatore su tutti i rate di
// respawn (CFG.respawn{Prey,Dec,Scav,Pred}Rate), non sulle soglie Below.
//
// "stagioni" = durata di una stagione in secondi: dichiarativa (la sim usa
// oggi la costante SEASON_LEN); variarla per scenario è lavoro futuro.
// I cap tarabili non oltrepassano i default MAX_* : views.js dimensiona gli
// InstancedMesh coi default — alzare i cap fuori mesh romperebbe il rendering
// (e "cap più alto = punteggio" è proprio la gaming che la Sfida punisce).
import { clamp, SEASON_LEN, MAX_PREY } from './config.js';
import { evalSurvival, evalHarmony, HARMONY_SPECIES } from './harmony.js';

// Difficoltà progressiva: Prativa (2 specie, nessun urto grave) -> Bosco
// (3 specie, urti medi) -> Tempesta (4 specie, urti pesanti, run più lunga).
// Semi scelti sui run di calibrazione (PROGRESS, issue #12): il 42 ha superato
// ogni configurazione testata; il 7 è solido nel balance gate (6 seed). Il seed
// 1 e' da evitare negli scenari con necrofagi: estinzione misurata a food
// 50-65 (coltello: min 1 su quasi ogni config).
export const SCENARIOS = [
  {
    id: 'prativa', name: 'Prativa', diff: 'Facile',
    desc: 'Due specie, urti nulli: solo siccità leggera. Per imparare la taratura.',
    seed: 7, durata: 420, stagioni: SEASON_LEN,
    specie: ['prey', 'pred'],
    modificatori: { fuoco: 0, epidemia: 0, siccita: 0.5 },
    tarabili: {
      prey0:   { min: 100, max: 250, def: 250, step: 10 },
      pred0:   { min: 8, max: 30, def: 16, step: 1 },
      food:    { min: 40, max: 120, def: 80, step: 5 },
      capPrey: { min: 400, max: MAX_PREY, def: MAX_PREY, step: 50 },
    },
  },
  {
    id: 'bosco', name: 'Bosco', diff: 'Medio',
    desc: 'Tre specie con decompositori; fuochi ed epidemie leggeri, siccità piena.',
    seed: 42, durata: 560, stagioni: SEASON_LEN,
    specie: ['prey', 'pred', 'dec'],
    modificatori: { fuoco: 0.5, epidemia: 0.5, siccita: 1 },
    tarabili: {
      prey0:       { min: 100, max: 250, def: 250, step: 10 },
      pred0:       { min: 8, max: 30, def: 16, step: 1 },
      dec0:        { min: 10, max: 40, def: 40, step: 5 },
      food:        { min: 30, max: 120, def: 60, step: 5 },
      maxfood:     { min: 1000, max: 5000, def: 5000, step: 250 },
      capPrey:     { min: 400, max: MAX_PREY, def: MAX_PREY, step: 50 },
      immigrazione: { min: 0, max: 3, def: 1, step: 0.1 },
    },
  },
  {
    id: 'tempesta', name: 'Tempesta', diff: 'Difficile',
    desc: 'Quattro specie e urti pesanti: fuochi intensi, epidemie ricorrenti, siccità doppia.',
    seed: 42, durata: 840, stagioni: SEASON_LEN,
    specie: ['prey', 'pred', 'dec', 'scav'],
    modificatori: { fuoco: 1.5, epidemia: 1.2, siccita: 2 },
    tarabili: {
      prey0:       { min: 100, max: 250, def: 250, step: 10 },
      pred0:       { min: 8, max: 30, def: 16, step: 1 },
      dec0:        { min: 10, max: 40, def: 40, step: 5 },
      scav0:       { min: 5, max: 25, def: 25, step: 5 },
      food0:       { min: 0, max: 3000, def: 1000, step: 100 },
      food:        { min: 20, max: 100, def: 50, step: 5 },
      maxfood:     { min: 1000, max: 5000, def: 5000, step: 250 },
      capPrey:     { min: 400, max: MAX_PREY, def: MAX_PREY, step: 50 },
      immigrazione: { min: 0, max: 3, def: 1, step: 0.1 },
    },
  },
];

export function scenarioById(id) {
  return SCENARIOS.find(s => s.id === id) || null;
}

// Taratura di partenza: tutti i knob al default dello scenario.
export function defaultCalibration(scenario) {
  const cal = {};
  for (const [k, t] of Object.entries(scenario.tarabili)) cal[k] = t.def;
  return cal;
}

// Clamp difensivo: valore non finito -> default; fuori range -> bordo.
export function clampCalibration(scenario, cal) {
  const out = {};
  for (const [k, t] of Object.entries(scenario.tarabili)) {
    let v = Number(cal ? cal[k] : undefined);
    if (!Number.isFinite(v)) v = t.def;
    out[k] = clamp(v, t.min, t.max);
  }
  return out;
}

/* ---------- taratura -> override CFG (pura: testabile nello smoke) ----------
   Ritorna [{ path, value }]: path = percorso con punti dentro CFG (indici tra
   parentesi quadre, es. 'weather.weights[0].drought'). `base` = i valori che
   CFG ha ORA — il chiamante (sfida.js) ripristina i default VERGINI prima di
   applicare, cosi le moltiplicazioni non si compongono tra run.
   Semantica (come da intestazione del modulo): i modificatori moltiplicano le
   probabilità CFG (fuoco/epidemia/siccita), "immigrazione" i rate di respawn
   (non le soglie Below), capPrey va in caps.prey (cap effettivo, ≤ MAX_PREY). */
export function calibrationOverrides(scenario, cal, base) {
  const ov = [];
  const set = (path, value) => ov.push({ path, value });
  const m = scenario.modificatori;
  if ('food' in cal) set('foodPerSec', cal.food);
  if ('maxfood' in cal) set('maxFood', cal.maxfood);
  if ('immigrazione' in cal) {
    const imm = cal.immigrazione;
    set('respawnPreyRate', base.respawnPreyRate * imm);
    set('respawnDecRate', base.respawnDecRate * imm);
    set('respawnScavRate', base.respawnScavRate * imm);
    set('respawnPredRate', base.respawnPredRate * imm);
  }
  set('fire.chance', base.fire.chance * m.fuoco);
  set('disease.chance', base.disease.chance * m.epidemia);
  base.weather.weights.forEach((w, i) => set(`weather.weights[${i}].drought`, w.drought * m.siccita));
  if ('capPrey' in cal) set('caps.prey', cal.capPrey);
  return ov;
}

/* ---------- modello di stato: setup -> running -> ended ---------- */

export function createGame(scenarioId) {
  const scenario = scenarioById(scenarioId);
  if (!scenario) throw new Error('scenario sconosciuto: ' + scenarioId);
  return {
    phase: 'setup',            // 'setup' | 'running' | 'ended'
    scenario,
    calibration: defaultCalibration(scenario),
    samples: [],               // storico run (~1Hz, forma di harmony.js) — Step 4
    score: null,               // { vivo, motivo, harmony } dopo endRun
  };
}

// Taratura modificabile SOLO in setup (la run usa la taratura fissata a start).
export function setCalibration(game, cal) {
  if (game.phase !== 'setup') throw new Error('tarabili solo in setup (fase: ' + game.phase + ')');
  game.calibration = clampCalibration(game.scenario, cal);
  return game;
}

export function startRun(game) {
  if (game.phase !== 'setup') throw new Error('startRun: fase inattesa ' + game.phase);
  game.phase = 'running';
  game.samples.length = 0;
  game.score = null;
  return game;
}

// Il sampler (Step 4) accrue i campioni; fuori da 'running' il push e' un
// no-op silenzioso (il sampler potrebbe tardare di un tick dopo la fine).
export function pushSample(game, sample) {
  if (game.phase !== 'running') return game;
  game.samples.push(sample);
  return game;
}

// Fine run: valuta sopravvivenza + armonia sulle specie attive dello scenario
// (Easy non esige i necrofagi) e con il cap tarato nella calibrazione.
export function endRun(game) {
  if (game.phase !== 'running') throw new Error('endRun: fase inattesa ' + game.phase);
  const opts = { species: game.scenario.specie, capPrey: game.calibration.capPrey };
  game.score = {
    ...evalSurvival(game.samples, opts),        // { vivo, motivo }
    harmony: evalHarmony(game.samples, opts),   // { totale, stabilita, rete, equilibrio, benessere }
  };
  game.phase = 'ended';
  return game;
}

// Retry: stesso seed e stessa taratura, storico e score azzerati -> setup.
export function resetGame(game) {
  game.phase = 'setup';
  game.samples.length = 0;
  game.score = null;
  return game;
}

// Esportato per i test/la UI: le specie canoniche valutate dall'engine.
export { HARMONY_SPECIES };