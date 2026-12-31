// Dashboard evolativa (issue #7): toggle 📈 / tasto E. Il campionamento vive in
// main.js (1 Hz → evolveHistory, effimero: si azzera al cambio di mondo via
// seed/tempo sim). Qui solo lettura: tab specie/tratto, banda p25–p75 + linea
// p50 su asse fisso (= clamp di mutazione), istogramma popolazione, trend Δp50.
import { clamp } from './config.js';
import { $ } from './dom.js';
import { preyCells, predCells, decCells, scavCells } from './state.js';
import { EVOLVE_SPECIES, EVOLVE_TRAITS, traitRange, traitStats, traitTrend, histogram, evolveHistory } from './evolve.js';
import { toast } from './ui-toast.js';
import { registerPanel, closeOtherPanels } from './ui-panel-sync.js';
import { t, onLangChange } from './i18n.js';

let evolveOpen = false;
let evolveSpecies = 'prey', evolveTrait = 'speed';
let evolvePanelAcc = 0;

const evolveCells = () => evolveSpecies === 'prey' ? preyCells
  : evolveSpecies === 'pred' ? predCells
  : evolveSpecies === 'scav' ? scavCells : decCells;

export function isEvolveOpen() { return evolveOpen; }
export function tickEvolvePanel(now) {
  if (evolveOpen && now - evolvePanelAcc >= 250) { evolvePanelAcc = now; drawEvolve(); }
}
export function openEvolve() {
  closeOtherPanels('evolve');
  evolveOpen = true;
  $('btn-evolve').classList.add('active');
  $('btn-evolve').setAttribute('aria-expanded', 'true');
  $('evolvepanel').classList.add('show');
  renderEvolveTabs();
  drawEvolve();
  toast('📈 ' + (matchMedia('(pointer: coarse)').matches
    ? t('evolve.openToastTouch')
    : t('evolve.openToast')));
}
export function closeEvolve() {
  if (!evolveOpen) return;
  evolveOpen = false;
  $('btn-evolve').classList.remove('active');
  $('btn-evolve').setAttribute('aria-expanded', 'false');
  $('evolvepanel').classList.remove('show');
}
registerPanel('evolve', closeEvolve);
export function toggleEvolve() { evolveOpen ? closeEvolve() : openEvolve(); }

/* listener dei controlli (pulsante, chiusura, tab): chiamato da ui.js wireUI.
   Delega sui tab: sono rebuildati a ogni cambio, niente listener per bottone. */
export function wireEvolveUI() {
  $('btn-evolve').onclick = toggleEvolve;
  $('evolvepanel-close').onclick = closeEvolve;
  $('evolve-tabs-species').onclick = e => {
    const b = e.target.closest('button');
    if (!b || !b.dataset.sp || b.dataset.sp === evolveSpecies) return;
    evolveSpecies = b.dataset.sp;
    renderEvolveTabs(); drawEvolve();
  };
  $('evolve-tabs-traits').onclick = e => {
    const b = e.target.closest('button');
    if (!b || !b.dataset.tr || b.dataset.tr === evolveTrait) return;
    evolveTrait = b.dataset.tr;
    renderEvolveTabs(); drawEvolve();
  };
}

function renderEvolveTabs() {
  $('evolve-tabs-species').innerHTML = EVOLVE_SPECIES.map(s =>
    '<button data-sp="' + s.key + '" class="' + (s.key === evolveSpecies ? 'active' : '') + '">' + t('evolve.species.' + s.key) + '</button>').join('');
  $('evolve-tabs-traits').innerHTML = EVOLVE_TRAITS.map(tr => {
    const label = t('evolve.trait.' + tr.key);
    return '<button data-tr="' + tr.key + '" class="' + (tr.key === evolveTrait ? 'active' : '') + '">' + label + '</button>';
  }).join('');
}
onLangChange(() => { if (evolveOpen) { renderEvolveTabs(); drawEvolve(); } });

function drawEvolve() {
  drawEvolveChart();
  drawEvolveHist();
  $('evolve-info').innerHTML = evolveInfoHtml();
}

function drawEvolveChart() {
  const cv = $('evolve-chart'), ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height, pad = 6;
  ctx.clearRect(0, 0, W, H);
  const [lo, hi] = traitRange(evolveSpecies, evolveTrait);
  const yOf = v => H - pad - ((clamp(v, lo, hi) - lo) / (hi - lo)) * (H - 2 * pad);
  ctx.strokeStyle = 'rgba(80,220,200,.15)';
  ctx.strokeRect(0.5, 0.5, W - 1, H - 1);
  ctx.fillStyle = '#7faeaa'; ctx.font = '9px sans-serif';
  ctx.fillText(hi >= 10 ? hi.toFixed(0) : hi.toFixed(1), 3, 10);
  ctx.fillText(lo >= 10 ? lo.toFixed(0) : lo.toFixed(1), 3, H - 3);
  // campioni non nulli (popolazione estinta = buca, non crash)
  const list = evolveHistory.list, pts = [];
  for (let i = 0; i < list.length; i++) {
    const st = list[i].sample[evolveSpecies][evolveTrait];
    if (st) pts.push({ i, p25: st.p25, p50: st.p50, p75: st.p75 });
  }
  if (pts.length < 2) {
    ctx.fillText('raccolgo dati (1 Hz)…', W / 2 - 42, H / 2 + 3);
    return;
  }
  const color = EVOLVE_SPECIES.find(s => s.key === evolveSpecies).color;
  const xOf = i => pad + (i / (list.length - 1)) * (W - 2 * pad);
  // banda p25–p75
  ctx.beginPath();
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k];
    k ? ctx.lineTo(xOf(p.i), yOf(p.p75)) : ctx.moveTo(xOf(p.i), yOf(p.p75));
  }
  for (let k = pts.length - 1; k >= 0; k--) ctx.lineTo(xOf(pts[k].i), yOf(pts[k].p25));
  ctx.closePath();
  ctx.fillStyle = color + '33';
  ctx.fill();
  // linea p50 (mediana)
  ctx.beginPath();
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k];
    k ? ctx.lineTo(xOf(p.i), yOf(p.p50)) : ctx.moveTo(xOf(p.i), yOf(p.p50));
  }
  ctx.strokeStyle = color; ctx.lineWidth = 1.5;
  ctx.stroke();
}

function drawEvolveHist() {
  const cv = $('evolve-hist'), ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height, pad = 3;
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(80,220,200,.15)';
  ctx.strokeRect(0.5, 0.5, W - 1, H - 1);
  const [lo, hi] = traitRange(evolveSpecies, evolveTrait);
  const vals = [];
  for (const c of evolveCells()) { const v = c.t[evolveTrait]; if (Number.isFinite(v)) vals.push(v); }
  const counts = histogram(vals, lo, hi, 24);
  let mx = 1;
  for (const n of counts) if (n > mx) mx = n;
  ctx.fillStyle = EVOLVE_SPECIES.find(s => s.key === evolveSpecies).color + 'aa';
  const bw = (W - 2 * pad) / counts.length;
  for (let b = 0; b < counts.length; b++) {
    const h = (counts[b] / mx) * (H - 2 * pad);
    ctx.fillRect(pad + b * bw + 0.5, H - pad - h, Math.max(1, bw - 1), h);
  }
}

function evolveInfoHtml() {
  const st = traitStats(evolveCells(), evolveTrait);
  const [lo, hi] = traitRange(evolveSpecies, evolveTrait);
  const tr = traitTrend(evolveHistory, evolveSpecies, evolveTrait);
  const f = v => v >= 10 ? v.toFixed(1) : v.toFixed(2);
  let html = st
    ? '<div class="row"><span>' + t('evolve.n') + '</span><b>' + st.n + '</b></div>' +
      '<div class="row"><span>' + t('evolve.quantiles') + '</span><b>' + f(st.p25) + ' · ' + f(st.p50) + ' · ' + f(st.p75) + '</b></div>' +
      '<div class="row"><span>' + t('evolve.mean') + '</span><b>' + f(st.mean) + '</b></div>'
    : '<div class="row"><span>' + t('evolve.n') + '</span><b>0</b></div>';
  if (tr) {
    const rel = tr.delta / (hi - lo);
    const arrow = rel > 0.005 ? '↑' : rel < -0.005 ? '↓' : '→';
    const col = rel > 0.005 ? '#7ff5d2' : rel < -0.005 ? '#ff8fa3' : '#9fd8cf';
    const win = Math.round(tr.t1 - tr.t0);
    html += '<div class="row"><span>' + t('evolve.trend', { s: win }) + '</span><b style="color:' + col + '">' +
      (tr.delta >= 0 ? '+' : '') + tr.delta.toFixed(3) + ' ' + arrow + '</b></div>' +
      '<div class="note">p50 ' + f(tr.first) + ' → ' + f(tr.last) + '</div>';
  }
  html += '<div class="note">' + t('evolve.note', { lo: f(lo), hi: f(hi) }) + '<br>' + t('evolve.close') + '</div>';
  return html;
}
