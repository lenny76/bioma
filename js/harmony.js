// Sfida (issue #12): motore di valutazione della modalità di gioco —
// sopravvivenza (gate del bilanciamento) + armonia (punteggio 0-100 con
// 4 sub-metriche visibili). Modulo PURO/headless: importa solo config.js
// (stesso pattern di evolve.js / inspect.js) — nessuna dipendenza da
// entities/sim/state, nessun import circolare, deterministico e testabile
// nello smoke.
//
// Input: campioni raccolti dal loop di gioco (~1 Hz, Step 4) durante la run:
//   { t, prey, pred, dec, scav, starved?, thirsty? }
// le popolazioni sono i numeri di celle; starved/thirsty sono i contatori
// CUMULATIVI di ST (il valutatore differenzia fra campioni consecutivi;
// se assenti si usa il fallback di churn delle prede).
//
// opts (opzionale): { species: chiavi attive dello scenario (default tutte e 4),
// capPrey: cap delle prede tarabile dello scenario (default MAX_PREY) }.
import { CFG, clamp, MAX_PREY } from './config.js';

export const HARMONY_SPECIES = ['prey', 'pred', 'dec', 'scav'];

// Popolazioni per definizione >= 0: qualsiasi valore non finito o negativo -> 0.
const num = v => (Number.isFinite(v) && v > 0 ? v : 0);

/* ---------- sopravvivenza (gate) ---------- */

// Stesse regole di temp/check-balance.mjs (prede mai < minPrey, predatori e
// necrofagi mai 0, picco prede >= minPeakPrey), ma applicate solo alle specie
// attive dello scenario: Easy (prede+pred) non esige la regola necrofagi.
export function evalSurvival(samples, opts = {}) {
  const species = Array.isArray(opts.species) ? opts.species : HARMONY_SPECIES;
  if (!samples || samples.length === 0) return { vivo: false, motivo: 'storico vuoto' };
  const s = CFG.harmony.surv;
  const has = k => species.includes(k);
  let minPrey = Infinity, maxPrey = -Infinity, minPred = Infinity, minScav = Infinity;
  for (const p of samples) {
    if (has('prey')) {
      const v = num(p.prey);
      if (v < minPrey) minPrey = v;
      if (v > maxPrey) maxPrey = v;
    }
    if (has('pred')) minPred = Math.min(minPred, num(p.pred));
    if (has('scav')) minScav = Math.min(minScav, num(p.scav));
  }
  if (has('prey') && minPrey < s.minPrey) return { vivo: false, motivo: `prede sotto ${s.minPrey}` };
  if (has('pred') && minPred < s.minPred) return { vivo: false, motivo: 'predatori estinti' };
  if (has('scav') && minScav < s.minScav) return { vivo: false, motivo: 'necrofagi estinti' };
  if (has('prey') && maxPrey < s.minPeakPrey) return { vivo: false, motivo: `picco prede sotto ${s.minPeakPrey}` };
  return { vivo: true, motivo: null };
}

/* ---------- armonia: helper ---------- */

// Score a discesa lineare: 100 entro [0, tol], 0 da tol+span in poi.
function fall(v, tol, span) {
  return clamp(1 - Math.max(0, v - tol) / span, 0, 1) * 100;
}

/* ---------- armonia: le 4 sub-metriche ---------- */

// Stabilità: min(score CV, score max-drawdown) sulle specie "gestite" (prede +
// predatori). CV = variazione relativa cronica (std/media: oscillazioni
// continue); DD = peggior crollo dal picco (crash stagionali/a cascata). I
// dec/scav sono ESCLUSA: le loro popolazioni tracciano il supply di carcasse
// (burst strutturali, CV 1.2-1.4 misurati su run reali) — la loro persistenza
// e' coperta da rete + gate. Senza prede/predatori attive: tutte le specie.
function scoreStabilita(samples, species) {
  const st = CFG.harmony.stab;
  const managed = species.filter(k => k === 'prey' || k === 'pred');
  const list = managed.length ? managed : species;
  let tot = 0;
  for (const sp of list) {
    const x = samples.map(p => num(p[sp]));
    const n = x.length;
    const m = x.reduce((a, b) => a + b, 0) / n;
    if (m < 1) continue;                        // specie assente: contributo 0 (gia' punita da rete)
    let sd = 0;
    for (const v of x) sd += (v - m) * (v - m);
    const cv = Math.sqrt(sd / n) / m;
    let runMax = 0, maxDD = 0;
    for (const v of x) {
      if (v > runMax) runMax = v;
      if (runMax >= 1) maxDD = Math.max(maxDD, (runMax - v) / runMax);
    }
    tot += Math.min(fall(cv, st.cvTol, st.cvSpan), fall(maxDD, st.ddTol, st.ddSpan));
  }
  return list.length ? tot / list.length : 0;
}

// Rete viva: frazione di campioni con almeno minVivo individui per specie attiva.
function scoreRete(samples, species) {
  const min = CFG.harmony.rete.minVivo;
  let tot = 0;
  for (const sp of species) {
    let alive = 0;
    for (const p of samples) if (num(p[sp]) >= min) alive++;
    tot += alive / samples.length;
  }
  return (tot / species.length) * 100;
}

// Equilibrio trofico: banda del rapporto pred/prey + penalità di "cap pinning"
// (prede inchiodate al cap = overshoot con starvation cronica).
function scoreEquilibrio(samples, species, capPrey) {
  const eq = CFG.harmony.eq;
  const hasPrey = species.includes('prey'), hasPred = species.includes('pred');
  const n = samples.length;
  let preySum = 0, predSum = 0, pinned = 0;
  for (const p of samples) {
    const prey = num(p.prey);
    preySum += prey;
    if (hasPred) predSum += num(p.pred);
    if (prey >= capPrey * eq.capPin) pinned++;
  }
  const preyMean = preySum / n;
  if (preyMean < 1) return 0;                       // prede estinte: nulla da bilanciare
  // Componente cap: 100 se la frazione di campioni "pinning" <= capPinTol, 0 >= capPinMax.
  const pinFrac = pinned / n;
  const capScore = fall(pinFrac, eq.capPinTol, eq.capPinMax - eq.capPinTol);
  if (!hasPred) return capScore;                    // scenario senza predatori: solo cap
  // Componente ratio: 100 dentro [ratioMin, ratioMax], 0 a ratioMin/ratioSpan e ratioMax*ratioSpan.
  const ratio = (predSum / n) / preyMean;
  let ratioScore;
  if (ratio >= eq.ratioMin && ratio <= eq.ratioMax) ratioScore = 100;
  else if (ratio < eq.ratioMin) {
    const dead = eq.ratioMin / eq.ratioSpan;
    ratioScore = clamp((ratio - dead) / (eq.ratioMin - dead), 0, 1) * 100;
  } else {
    const dead = eq.ratioMax * eq.ratioSpan;
    ratioScore = clamp((dead - ratio) / (dead - eq.ratioMax), 0, 1) * 100;
  }
  return (eq.wRatio * ratioScore + eq.wCap * capScore) / (eq.wRatio + eq.wCap);
}

// Benessere: tasso di mortalità da fame/disidratazione per individuo al secondo
// (delta dei contatori cumulativi). Senza dati di morte: fallback di churn
// relativo delle prede (|Δ| medio per campione).
function scoreBenessere(samples, species) {
  const ben = CFG.harmony.ben;
  const n = samples.length;
  const hasDeaths = samples.some(p => Number.isFinite(p.starved) || Number.isFinite(p.thirsty));
  if (hasDeaths) {
    let deaths = 0;
    for (let i = 1; i < n; i++) {
      const a = samples[i - 1], b = samples[i];
      deaths += Math.max(0, num(b.starved) - num(a.starved));
      deaths += Math.max(0, num(b.thirsty) - num(a.thirsty));
    }
    let popSum = 0;
    for (const p of samples) for (const sp of species) popSum += num(p[sp]);
    const meanPop = popSum / n;
    if (meanPop < 1) return 0;                      // mondo morto: nessun benessere
    const dur = Math.max(1, num(samples[n - 1].t) - num(samples[0].t));
    return fall(deaths / (dur * meanPop), ben.tol, ben.max - ben.tol);
  }
  const x = samples.map(p => num(p.prey));
  let churn = 0;
  for (let i = 1; i < n; i++) churn += Math.abs(x[i] - x[i - 1]) / (x[i - 1] + 1);
  churn /= Math.max(1, n - 1);
  return fall(churn, ben.fbTol, ben.fbMax - ben.fbTol);
}

/* ---------- armonia: punteggio totale ---------- */

// { totale, stabilita, rete, equilibrio, benessere } — tutte 0-100; totale =
// media pesata dei 4 sotto-punteggi (pesi in CFG.harmony.pesi).
export function evalHarmony(samples, opts = {}) {
  const zero = { totale: 0, stabilita: 0, rete: 0, equilibrio: 0, benessere: 0 };
  const all = Array.isArray(opts.species) ? opts.species : HARMONY_SPECIES;
  const species = all.filter(k => HARMONY_SPECIES.includes(k));
  const capPrey = Number.isFinite(opts.capPrey) && opts.capPrey > 0 ? opts.capPrey : MAX_PREY;
  if (!samples || samples.length === 0 || species.length === 0) return zero;
  const p = CFG.harmony.pesi;
  const stabilita = scoreStabilita(samples, species);
  const rete = scoreRete(samples, species);
  const equilibrio = scoreEquilibrio(samples, species, capPrey);
  const benessere = scoreBenessere(samples, species);
  const wSum = p.stabilita + p.rete + p.equilibrio + p.benessere;
  const totale = wSum > 0
    ? (p.stabilita * stabilita + p.rete * rete + p.equilibrio * equilibrio + p.benessere * benessere) / wSum
    : 0;
  return { totale, stabilita, rete, equilibrio, benessere };
}