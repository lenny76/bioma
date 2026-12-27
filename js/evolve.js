// Dashboard evolativa (issue #7): statistiche delle distribuzioni dei tratti.
// Modulo PURO/headless: importa solo config.js (clamp dei range) — niente
// entities/sim/state, quindi nessuna dipendenza circolare e testabile nello
// smoke. Il campionamento vive nel loop client (main.js, 1 Hz): funziona in
// entrambe le modalità perché in server mode i proxy cella portano già i
// tratti (t) dagli snapshot (e i tratti non mutano durante la vita).
import { CFG, clamp } from './config.js';

/* 4 specie (colori = legenda) × 5 tratti. L'ordine dei tab segue questo. */
export const EVOLVE_SPECIES = [
  { key: 'prey', label: '🟢 Prede', color: '#4df0c0' },
  { key: 'pred', label: '🔴 Pred.', color: '#ff5d8f' },
  { key: 'dec',  label: '🟤 Dec.',  color: '#c8a050' },
  { key: 'scav', label: '🟠 Necro.', color: '#f08a3c' },
];
export const EVOLVE_TRAITS = [
  { key: 'speed', label: 'Velocità' },
  { key: 'size',  label: 'Dimensione' },
  { key: 'sense', label: 'Senso' },
  { key: 'eff',   label: 'Efficienza' },
  { key: 'res',   label: 'Resistenza' },
  { key: 'maxAge', label: 'Longevità' },   // #10: senescenza - distribuzione di maxAge per specie
  // tratti comportamentali ereditabili (prede: timidezza/branco; predatori: aggressività/territorio)
  { key: 'tim',   label: 'Timidezza' },
  { key: 'herd',  label: 'Branco' },
  { key: 'agg',   label: 'Aggressività' },
  { key: 'terr',  label: 'Territorio' },
];

/* Range del tratto per specie: specchio dei clamp di mutazione (CFG.clamp) —
   asse Y fisso → grafici confrontabili nel tempo e tra run. Le specie con
   clamp dedicato (dec per la velocità, scav per il senso) usano il loro.
   Restituisce una COPIA: il chiamante può mutare senza toccare CFG. */
export function traitRange(speciesKey, traitKey) {
  if (traitKey === 'speed') return speciesKey === 'dec' ? [...CFG.clamp.speed.dec] : [...CFG.clamp.speed.other];
  if (traitKey === 'sense') return speciesKey === 'scav' ? [...CFG.clamp.senseScav] : [...CFG.clamp.sense];
  if (traitKey === 'size') return [...CFG.clamp.size];
  if (traitKey === 'eff') return [...CFG.clamp.eff];
  if (traitKey === 'res') return [...CFG.clamp.res];
  if (traitKey === 'maxAge') return [...CFG.clamp.maxAge];   // #10
  if (traitKey === 'tim' || traitKey === 'herd' || traitKey === 'agg' || traitKey === 'terr') {
    return [...CFG.behavior.clamp];
  }
  return [0, 1];
}

/* Quantile con interpolazione lineare (metodo R-7). L'array DEVE essere
   ordinato (traitStats ordina una volta per campione). Vuoto -> NaN. */
export function quantile(sorted, q) {
  const n = sorted.length;
  if (!n) return NaN;
  if (n === 1) return sorted[0];
  const pos = (n - 1) * clamp(q, 0, 1);
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/* Istogramma: conteggi su `bins` bin uniformi su [min, max). Valori fuori
   range trattenuti ai bin estremi (difensivo: snapshot/vecchi tratti possono
   essere appena fuori clamp). Range degenere -> tutto zero. */
export function histogram(values, min, max, bins = 24) {
  const counts = new Array(bins).fill(0);
  if (!(max > min) || bins < 1) return counts;
  const span = (max - min) / bins;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    let b = Math.floor((v - min) / span);
    if (b < 0) b = 0; else if (b >= bins) b = bins - 1;
    counts[b]++;
  }
  return counts;
}

/* Statistiche di un tratto per una specie: n + quantili + media.
   Vuoto (o tutti non finiti) -> null. */
export function traitStats(cells, traitKey) {
  const vals = [];
  for (const c of cells) {
    const v = c && c.t ? c.t[traitKey] : undefined;
    if (Number.isFinite(v)) vals.push(v);
  }
  if (!vals.length) return null;
  vals.sort((a, b) => a - b);
  let sum = 0;
  for (const v of vals) sum += v;
  return {
    n: vals.length,
    p25: quantile(vals, 0.25),
    p50: quantile(vals, 0.5),
    p75: quantile(vals, 0.75),
    mean: sum / vals.length,
  };
}

/* Un campione per tutte le specie (voce di storico): groups =
   { prey: cells[], pred: [], dec: [], scav: [] }. */
export function sampleEvolution(groups) {
  const out = {};
  for (const sp of EVOLVE_SPECIES) {
    const cells = groups[sp.key] || [];
    const row = {};
    for (const tr of EVOLVE_TRAITS) row[tr.key] = traitStats(cells, tr.key);
    out[sp.key] = row;
  }
  return out;
}

/* ---------- storico (ring buffer effimero: NON persistito) ---------- */
export function newEvolveHistory(max = 240) {
  return { list: [], seed: null, t: -Infinity, max };
}

/* traccina un campione: cambio seed OR tempo sim che torna indietro
   (↺ Reset / mondo nuovo) -> storico azzerato. Altrimenti push + cap. */
export function trackSample(hist, simT, seed, sample) {
  if (seed !== hist.seed || simT < hist.t) hist.list.length = 0;
  hist.seed = seed; hist.t = simT;
  hist.list.push({ t: simT, sample });
  if (hist.list.length > hist.max) hist.list.shift();
  return hist;
}

/* Storico della sessione corrente (singleton: main.js campiona, ui.js legge,
   sim.js resetta in resetSim). Default di resetEvolution per la UI/sim. */
export const evolveHistory = newEvolveHistory();

export function resetEvolution(hist = evolveHistory) {
  hist.list.length = 0;
  hist.seed = null;
  hist.t = -Infinity;
  return hist;
}

/* Trend di selezione sulla finestra di storico: Δp50 (ultimo − primo),
   saltando le voci null (popolazione estinta, o avvio in server mode prima
   del primo snapshot): il trend usa il primo e l'ultimo campione CON dati.
   Meno di 2 campioni con dati -> null. t0/t1 = istanti dei due estremi
   (la UI li usa per etichettare la finestra reale, non quella del ring). */
export function traitTrend(hist, speciesKey, traitKey) {
  const list = hist.list;
  let first = null, last = null, t0 = 0, t1 = 0, n = 0;
  for (const e of list) {
    const row = e.sample[speciesKey];
    const st = row && row[traitKey];
    if (!st) continue;
    n++;
    if (n === 1) { first = st.p50; t0 = e.t; }
    last = st.p50; t1 = e.t;
  }
  if (n < 2) return null;
  return { first, last, delta: last - first, n, t0, t1 };
}
