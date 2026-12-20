// Sfida (issue #13, #16): scenario di gioco + modello di stato — modulo PURO/headless.
// Importa solo config.js + harmony.js (nessun ciclo con entities/sim/state):
// deterministico e testabile nello smoke. L'applicazione REALE delle tarature
// alla sim (override CFG + spawn/poda dei gruppi) vive nello Step 4 (host.js);
// qui ci sono solo DATI (SCENARIOS), TRANSIZIONI di fase, la catena di
// sblocco (isUnlocked/nextScenarioId, issue #16) e i suggerimenti post-run
// (runHints, issue #16).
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
import { CFG, clamp, SEASON_LEN, MAX_PREY } from './config.js';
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

/* ---------- progressione (issue #16): catena di sblocco ----------
   L'ordine di SCENARIOS è l'ordine di difficoltà: lo scenario i-esimo si
   sblocca quando il giocatore ha SUPERATO (gate di sopravvivenza) lo
   scenario precedente. `passed` = id già superati (persistenza:
   localStorage, gestita da sfida.js). Puro: testabile nello smoke. */
export function isUnlocked(id, passed) {
  const i = SCENARIOS.findIndex(x => x.id === id);
  if (i < 0) return false;
  return i === 0 || (Array.isArray(passed) && passed.includes(SCENARIOS[i - 1].id));
}

// Id dello scenario successivo (null sull'ultimo): il banner di sblocco
// della schermata risultato nomina chi si apre superando questo scenario.
export function nextScenarioId(id) {
  const i = SCENARIOS.findIndex(x => x.id === id);
  return i >= 0 && i < SCENARIOS.length - 1 ? SCENARIOS[i + 1].id : null;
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

/* ---------- hints (issue #16): «cosa migliorare» dopo una run ----------
   Funzione PURA sullo stato di gioco (campioni + score + scenario + taratura):
   traduce la valutazione in consigli agganciati ai knob che lo scenario ha
   DAVVERO (si citano solo i knob con margine nel range; se non ce n'è
   nessuno: advice sulle valvole live). Priorità per gravità: gate fallito ->
   benessere -> equilibrio -> stabilità -> rete viva; max HINT_MAX, almeno uno
   sempre (lode sulla run perfetta, advice generica altrimenti). Nessun
   DOM/RNG: deterministico e testabile nello smoke. */
const SPECIES_IT = { prey: 'prede', pred: 'predatori', dec: 'decompositori', scav: 'necrofagi' };
const HINT_MAX = 4;
// Bandiere di giudizio sulle sub-metriche (0-100): sotto = «area da lavorare».
const WEAK = { benessere: 50, equilibrio: 60, stabilita: 50, rete: 70 };
const num = v => (Number.isFinite(v) && v > 0 ? v : 0);

export function runHints(game) {
  if (!game || !game.score) return [];
  const s = game.scenario, cal = game.calibration, sc = game.score, h = sc.harmony;
  const samples = Array.isArray(game.samples) ? game.samples : [];
  if (samples.length === 0) return ['Run senza campioni: la simulazione non è corsa (in pausa il timer si ferma).'];
  const out = [];
  const has = k => Object.prototype.hasOwnProperty.call(s.tarabili, k);
  const room = k => has(k) && num(cal[k]) < s.tarabili[k].max;   // knob con margine da muovere
  const or = list => list.filter(Boolean).join(' oppure ');

  // Segnali grezzi dai campioni: tassi di mortalità (come il benessere),
  // cap-pinning e rapporto pred/prey (come l'equilibrio).
  const n = samples.length, first = samples[0], last = samples[n - 1];
  const dur = Math.max(1, num(last.t) - num(first.t));
  const delta = (a, b) => Math.max(0, num(b) - num(a));
  const eq = CFG.harmony.eq;
  const capPrey = num(cal.capPrey) || MAX_PREY;
  const hasPred = s.specie.includes('pred');
  let popSum = 0, preySum = 0, predSum = 0, preyMin = Infinity, pinned = 0;
  const minOf = sp => Math.min(...samples.map(p => num(p[sp])));
  for (const p of samples) {
    const prey = num(p.prey);
    preySum += prey;
    if (prey < preyMin) preyMin = prey;
    if (prey >= capPrey * eq.capPin) pinned++;
    if (hasPred) predSum += num(p.pred);
    for (const sp of s.specie) popSum += num(p[sp]);
  }
  const meanPop = Math.max(1, popSum / n);
  const starvRate = delta(first.starved, last.starved) / (dur * meanPop);
  const thirRate = delta(first.thirsty, last.thirsty) / (dur * meanPop);
  const preyMean = preySum / n;
  const ratio = preyMean >= 1 && hasPred ? (predSum / n) / preyMean : 0;

  // 1) gate fallito: advice agganciato al motivo registrato da evalSurvival
  if (!sc.vivo && sc.motivo) {
    if (sc.motivo.startsWith('prede sotto')) {
      out.push('Le prede sono finite: ' +
        or([room('food') && 'alza 🌱 food', room('pred0') && 'abbassa 🔴 pred0']) +
        "; in run usa ☄ cibo d'emergenza per rialzarle.");
    } else if (sc.motivo === 'predatori estinti') {
      out.push('Predatori estinti (senza prede non mangiano): ' +
        or([room('pred0') && 'alza 🔴 pred0', room('food') && 'alza 🌱 food', room('prey0') && 'alza 🟢 prey0']) + '.');
    } else if (sc.motivo === 'necrofagi estinti') {
      out.push('Necrofagi estinti (poche carcasse in giro): più prede/predatori a supporto della rete' +
        (room('scav0') ? ' o parti con più 🟠 scav0' : '') + '.');
    } else if (sc.motivo.startsWith('picco prede')) {
      out.push('Le prede non decollano (picco sotto 40): meno predazione' +
        (room('pred0') ? ' (abbassa 🔴 pred0)' : '') + (has('food') ? ' e più 🌱 food' : '') + '.');
    } else {
      out.push('Run non valutata: ' + sc.motivo + '.');
    }
  }

  // 2) benessere: mortri da fame o da sete (il dominante decide l'advice)
  if (h.benessere < WEAK.benessere) {
    if (starvRate >= thirRate) {
      out.push('Troppa fame: ' + (or([
        room('food') && 'alza 🌱 food',
        room('capPrey') && 'abbassa 🧮 capPrey',
        room('prey0') && 'abbassa 🟢 prey0',
        has('immigrazione') && num(cal.immigrazione) > s.tarabili.immigrazione.min && 'abbassa 🚶 immigrazione',
      ]) || "in run usa ☄ cibo d'emergenza e 🚶 immigrazione bassa") + '.');
    } else {
      out.push('Troppa sete: monitora 🌘 (siccità in arrivo) e in run usa ☄ cibo d\'emergenza per tenere il branco vicino ai fiumi.');
    }
  }

  // 3) equilibrio: cap pinning (overshoot cronico) o rapporto pred/prey fuori banda
  if (h.equilibrio < WEAK.equilibrio && preyMean >= 1) {
    if (pinned / n > eq.capPinTol) {
      out.push('Prede inchiodate al cap (overshoot cronico): ' + or([
        room('capPrey') && 'abbassa 🧮 capPrey',
        room('prey0') && 'abbassa 🟢 prey0',
        room('pred0') && 'alza 🔴 pred0',
        room('food') && 'abbassa 🌱 food',
      ]) + '.');
    } else if (ratio > eq.ratioMax) {
      out.push('Predatori troppi per quante prede: ' +
        (or([room('pred0') && 'abbassa 🔴 pred0', room('prey0') && 'alza 🟢 prey0', room('food') && 'alza 🌱 food']) ||
          "in run usa ☄ cibo d'emergenza per più prede") + '.');
    } else if (ratio < eq.ratioMin) {
      out.push('Predatori pochi per quante prede: ' +
        (or([room('pred0') && 'alza 🔴 pred0', room('prey0') && 'abbassa 🟢 prey0', room('food') && 'abbassa 🌱 food']) ||
          'in run usa 🚶 immigrazione bassa') + '.');
    }
  }

  // 4) stabilità: oscillazioni croniche o crash
  if (h.stabilita < WEAK.stabilita) {
    const soft = [has('prey0') && 'prey0', has('pred0') && 'pred0'].filter(Boolean);
    out.push('Popolazioni molto oscillanti (crash o picchi): taratura più morbida' +
      (soft.length ? ' — ' + soft.join('/') + ' vicino ai default' : '') +
      (has('food') ? ', meno 🌱 food' : '') + '.');
  }

  // 5) rete viva: specie estinte (o sempre sotto un individuo)
  if (h.rete < WEAK.rete) {
    const gone = s.specie.filter(sp => minOf(sp) < 1);
    out.push(gone.length
      ? `Rete viva fragile: ${gone.map(sp => SPECIES_IT[sp]).join(', ')} si ${gone.length > 1 ? 'sono estinte' : 'si estinta'} — più prede/cibo a supporto della rete.`
      : 'Rete viva fragile: qualche specie vive sempre sotto un individuo — più prede/cibo a supporto.');
  }

  // 6) niente di grave: lode (run da manuale) o advice generica
  if (!out.length) {
    out.push(sc.vivo && h.totale >= 70
      ? `✓ Run da manuale: sopravvivenza superata con armonia ${Math.round(h.totale)}/100. Riprova per battere il record o passa allo scenario successivo.`
      : 'Nessun problema grave: stringi la taratura (food/prede/predatori) — le gauge live in run indicano dove intervenire.');
  }
  return out.slice(0, HINT_MAX);
}