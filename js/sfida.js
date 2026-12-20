// Sfida (issue #14): controller di gioco — modulo SOLO browser (DOM).
// Possiede lo stato di gioco (js/scenarios.js), la schermata di setup
// (scenario picker + slider di taratura), l'applicazione della taratura alla
// sim (override CFG + reset del mondo col seed dello scenario + tune delle
// popolazioni), il sampler ~1Hz e il timer della run.
//
// La Sfida gira in modalità SOLO: la taratura muta la CFG di questo client e
// la simulazione vive nel browser (host.js). Con server la sim è remota e
// condivisa: il pannello si apre con un avviso e «Inizia» è disabilitato
// (la sandbox OBSERVA resta intatta).
//
// Nessun import da ui.js (dipendenza one-way: ui.js importa isSfidaOpen/
// closeSfida per la catena ESC) — nessun import circolare.
import { SCENARIOS, scenarioById, createGame, setCalibration, startRun, pushSample,
  endRun, resetGame, calibrationOverrides } from './scenarios.js';
import { CFG, $ } from './config.js';
import { ST, preyCells, predCells, decCells, scavCells, foodList } from './state.js';
import { Cell, Food, spawnOnLand, spawnFoodOnLand } from './entities.js';
import { solo, send } from './net.js';

let game = null;            // { phase, scenario, calibration, samples, score } (scenarios.js)
let open = false;           // pannello visibile
let runT0 = 0;              // ST.simT all'avvio: elapsed = ST.simT - runT0 (tempo DI SIM)
let lastSample = 0;         // elapsed dell'ultimo campione pushato
let startCounts = null;     // popolazioni subito dopo il tune (verifica deterministica)

/* ---------- percorso CFG: 'a.b[0].c' -> lettura/scrittura ---------- */
function pathGet(obj, path) {
  let cur = obj;
  for (const part of path.replace(/\[(\d+)\]/g, '.$1').split('.')) {
    if (cur == null) return undefined;
    cur = cur[part];
  }
  return cur;
}
function pathSet(obj, path, value) {
  const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) cur = cur[parts[i]];
  cur[parts[parts.length - 1]] = value;
}

// Valori VERGINI di tutti i percorsi sovrascrivibili (catturati al caricamento
// del modulo, prima di ogni run): il ripristino torna sempre ai default di
// equilibrio, mai agli override dello scenario precedente (niente compostaggio).
const VIRGIN_PATHS = ['foodPerSec', 'maxFood', 'respawnPreyRate', 'respawnDecRate',
  'respawnScavRate', 'respawnPredRate', 'fire.chance', 'disease.chance', 'caps.prey',
  'weather.weights[0].drought', 'weather.weights[1].drought',
  'weather.weights[2].drought', 'weather.weights[3].drought'];
const VIRGIN = {};
for (const p of VIRGIN_PATHS) VIRGIN[p] = pathGet(CFG, p);

function restoreDefaults() {
  for (const [p, v] of Object.entries(VIRGIN)) pathSet(CFG, p, v);
}
function applyOverrides(ov) {
  for (const { path, value } of ov) pathSet(CFG, path, value);
}

/* ---------- reset mondo + tune alle tarature ----------
   send('seed') = setSeed + initTerrain + resetSim (COMANDO host.js: niente
   save — il salvataggio sandbox resta intatto). resetSim risemina i default
   (250/30/40/25/1000): qui si poda la coda (deterministico, nessun RNG) o si
   spawnano sulla terra fino ai numeri tarati. destroy() deregistra dalla
   griglia; nessuna carcassa (cellule mai vissute). */
function tuneGroup(arr, target, kind) {
  while (arr.length > target) { const c = arr.pop(); c.destroy(); }
  while (arr.length < target) { const p = spawnOnLand(); arr.push(new Cell(p.x, p.z, kind)); }
}
function tuneFood(target) {
  while (foodList.length > target) { const f = foodList.pop(); f.destroy(); }
  while (foodList.length < target) { const p = spawnFoodOnLand(); foodList.push(new Food(p.x, p.z)); }
}
function startWorld(scenario, cal) {
  send({ cmd: 'seed', v: scenario.seed });
  tuneGroup(preyCells, cal.prey0, 'prey');
  tuneGroup(predCells, cal.pred0, 'pred');
  if ('dec0' in cal) tuneGroup(decCells, cal.dec0, 'dec');
  if ('scav0' in cal) tuneGroup(scavCells, cal.scav0, 'scav');
  if ('food0' in cal) tuneFood(cal.food0);
  runT0 = ST.simT;
  lastSample = 0;
  startCounts = { prey: preyCells.length, pred: predCells.length, dec: decCells.length,
    scav: scavCells.length, food: foodList.length };
  pushSample(game, mkSample(0));   // baseline t=0
}

/* ---------- sampler ~1Hz (tempo di sim) + timer della run ---------- */
function mkSample(elapsed) {
  return { t: elapsed, prey: preyCells.length, pred: predCells.length,
    dec: decCells.length, scav: scavCells.length, starved: ST.starved, thirsty: ST.thirsty };
}

// Chiamato ogni frame da main.js: campiona (~1s di sim) e termina la run a
// durata. Fuori da 'running' è un no-op (il sampler può tardare un tick dopo
// la fine — pushSample lo scarta comunque in silenzio).
export function sfidaTick() {
  if (!game || game.phase !== 'running') return;
  const elapsed = ST.simT - runT0;
  if (elapsed - lastSample >= 1) {
    lastSample = elapsed;
    pushSample(game, mkSample(elapsed));
    renderStatus();
  }
  if (elapsed >= game.scenario.durata) finishRun();
}

// Fine run: punteggio (endRun) + ripristino dei default CFG (la run valutata è
// finita: la sim continua sotto l'equilibrio di osservazione) + vista risultato.
function finishRun() {
  endRun(game);                 // { vivo, motivo, harmony }
  restoreDefaults();
  renderStatus();               // nasconde la riga HUD
  openSfida();                  // il risultato deve essere visto
  renderSfida();
}

/* ---------- UI: metadati dei knob + builder delle viste ----------
   Tutto il DOM del pannello è renderizzato qui (innerHTML + delega eventi su
   #sfida-body): niente listener per bottone, niente stato duplicato — la
   fonte è sempre `game` (scenarios.js). */
// Etichette per il giocatore dei tarabili (scenarios.js porta min/max/def/step).
const KNOBS = {
  prey0:        { label: '🟢 Prede iniziali' },
  pred0:        { label: '🔴 Predatori iniziali' },
  dec0:         { label: '🟤 Decompositori iniziali' },
  scav0:        { label: '🟠 Necrofagi iniziali' },
  food0:        { label: '☄ Cibo iniziale' },
  food:         { label: '🌱 Cibo al secondo' },
  maxfood:      { label: '📦 Riserva di cibo max' },
  capPrey:      { label: '🧮 Cap delle prede' },
  immigrazione: { label: '🚶 Immigrazione' },
};
const SPECIES_EMOJI = { prey: '🟢', pred: '🔴', dec: '🟤', scav: '🟠' };
const fmtVal = (k, v) => (k === 'immigrazione' ? v.toFixed(1) : String(Math.round(v)));
const knobLabel = k => (KNOBS[k] || { label: k }).label;

// Card scenario: difficoltà, descrizione, durata/specie/seed, pesi dei modificatori.
function scenarioCard(s, i) {
  const active = game && game.scenario.id === s.id;
  const sp = s.specie.map(k => SPECIES_EMOJI[k]).join('');
  const m = s.modificatori;
  return `<button class="sf-card${active ? ' active' : ''}" data-id="${s.id}">
    <b>${s.name} <span class="sf-diff d${i}">${s.diff}</span></b>
    <span class="sf-desc">${s.desc}</span>
    <span class="sf-meta">${s.durata}s · ${sp} · seed #${s.seed}</span>
    <span class="sf-meta" title="pesi dei disturbanti: fuoco · epidemia · siccità">🔥×${m.fuoco} · 🦠×${m.epidemia} · 🌵×${m.siccita}</span>
  </button>`;
}

// Slider di un tarabile: range visibile + default + badge del valore live.
function slideHtml(k, t, v) {
  return `<div class="sf-slide">
    <div class="sf-slide-head"><span>${knobLabel(k)}</span><b>${fmtVal(k, v)}</b></div>
    <input type="range" data-k="${k}" min="${t.min}" max="${t.max}" step="${t.step}" value="${v}" aria-label="${knobLabel(k)}">
    <div class="sf-range-hint">${t.min} – ${t.max} · def ${t.def}</div>
  </div>`;
}

// "Budget" live della taratura: lo stato di partenza risultante (solo lettura,
// aggiornato a ogni input degli slider senza ri-renderizzare il pannello).
function renderBudget() {
  const el = $('sfida-budget');
  if (!el || !game) return;
  const c = game.calibration, parts = [];
  if ('prey0' in c) parts.push('🟢 ' + c.prey0);
  if ('pred0' in c) parts.push('🔴 ' + c.pred0);
  if ('dec0' in c) parts.push('🟤 ' + c.dec0);
  if ('scav0' in c) parts.push('🟠 ' + c.scav0);
  if ('food0' in c) parts.push('☄ init ' + c.food0);
  if ('food' in c) parts.push('🌱 ' + c.food + '/s');
  if ('maxfood' in c) parts.push('📦 ' + c.maxfood);
  if ('capPrey' in c) parts.push('🧮 ' + c.capPrey);
  if ('immigrazione' in c) parts.push('🚶 ×' + c.immigrazione.toFixed(1));
  el.textContent = 'Stato di partenza: ' + parts.join(' · ');
}

function viewSetup() {
  const s = game.scenario, cal = game.calibration;
  const slides = Object.entries(s.tarabili).map(([k, t]) => slideHtml(k, t, cal[k])).join('');
  // la taratura muta la CFG del client: con server la sim è remota/condivisa
  const note = solo ? '' :
    '<div class="sf-note">⚠ Con un server la simulazione è remota e condivisa: la taratura ' +
    'agisce solo nel browser. Gioca la Sfida in modalità solo (URL con <b>?solo=1</b>, ' +
    'hosting statico o server spento).</div>';
  return `<div class="sf-sec">Scegli lo scenario</div>
    <div class="sf-cards">${SCENARIOS.map(scenarioCard).join('')}</div>
    <div class="sf-sec">Taratura — ${s.name}</div>
    <div class="sf-slides">${slides}</div>
    <div id="sfida-budget" class="sf-budget"></div>
    <div class="sf-actions"><button id="sf-start" class="sf-primary">▶ Inizia la run</button></div>
    ${note}`;
}

function viewRunning() {
  const s = game.scenario;
  const el = Math.min(s.durata, Math.max(0, Math.floor(ST.simT - runT0)));
  const pct = Math.round((el / s.durata) * 100);
  return `<div class="sf-sec">Run in corso — ${s.name}</div>
    <div class="sf-progress"><b>${el}s</b> / ${s.durata}s · 🟢 ${preyCells.length} · 🔴 ${predCells.length}</div>
    <div class="sf-bar"><i style="width:${pct}%"></i></div>
    <div class="sf-actions">
      <button id="sf-close-run" class="sf-primary">👁 Osserva il bioma</button>
      <button id="sf-abort" class="sf-danger">✕ Annulla la run</button>
    </div>
    <div class="sf-note">La run continua anche con questo pannello chiuso (chip 🎯 in alto).
    <b>Spazio</b> pausa la simulazione e con essa il timer della run.</div>`;
}

function viewEnded() {
  const s = game.scenario, sc = game.score, h = sc.harmony;
  const gate = sc.vivo
    ? '<div class="sf-gate ok">✓ Sopravvivenza superata</div>'
    : `<div class="sf-gate bad">✗ Sopravvivenza fallita — ${sc.motivo}</div>`;
  const metric = (name, v) => {
    const p = Math.round(v);
    return `<div class="sf-metric"><span>${name}</span><div class="sf-bar"><i style="width:${p}%"></i></div><b>${p}</b></div>`;
  };
  return `<div class="sf-sec">Risultato — ${s.name}</div>
    ${gate}
    <div class="sf-score">Armonia <b>${Math.round(h.totale)}</b><span>/100</span></div>
    ${metric('Stabilità', h.stabilita)}
    ${metric('Rete viva', h.rete)}
    ${metric('Equilibrio trofico', h.equilibrio)}
    ${metric('Benessere', h.benessere)}
    <div class="sf-actions">
      <button id="sf-retry" class="sf-primary">↺ Riprova — stessa taratura</button>
      <button id="sf-menu">🎯 Cambia scenario</button>
    </div>`;
}

/* ---------- rendering + transizioni di vista ---------- */
function renderSfida() {
  const body = $('sfida-body');
  if (!body) return;
  if (!game) game = createGame(SCENARIOS[0].id);   // prima apertura: Prativa
  body.innerHTML = game.phase === 'running' ? viewRunning()
    : game.phase === 'ended' ? viewEnded() : viewSetup();
  if (game.phase === 'setup') renderBudget();
}

export function isSfidaOpen() { return open; }

export function openSfida() {
  if (open) return;
  open = true;
  renderSfida();
  $('sfida').classList.add('show');
}

export function closeSfida() {
  if (!open) return;
  open = false;
  $('sfida').classList.remove('show');
}

export function toggleSfida() { if (open) closeSfida(); else openSfida(); }

// Chip di stato durante la run (in alto: nome scenario, tempo, prede). Nascosto
// fuori da 'running': il risultato vive nel pannello, non in un toast effimero.
function renderStatus() {
  const chip = $('sfidahud');
  if (!chip) return;
  if (game && game.phase === 'running') {
    const el = Math.min(game.scenario.durata, Math.max(0, Math.floor(ST.simT - runT0)));
    chip.classList.add('show');
    $('sfida-name').textContent = '🎯 ' + game.scenario.name;
    $('sfida-clock').textContent = el + '/' + game.scenario.durata + 's · 🟢' + preyCells.length;
  } else chip.classList.remove('show');
}

/* ---------- azioni ---------- */
// Card scenario cliccata in setup: scenario nuovo -> taratura ai default
// (i tarabili cambiano tra scenario, non ha senso portarli over).
function selectScenario(id) {
  if (game && game.phase === 'setup' && game.scenario.id === id) return;
  game = createGame(id);
  renderSfida();
}

// «Inizia»: applica la taratura alla sim e parte la run.
//  1. restoreDefaults() — la CFG torna ai valori VERGINI (i modificatori sono
//     moltiplicativi: applicarli sopra gli override della run precedente li
//     composterebbero);
//  2. calibrationOverrides usa la CFG appena ripristinata come base;
//  3. startRun fissa la fase 'running' (la taratura non è più modificabile);
//  4. startWorld risemina col seed dello scenario e porta i gruppi ai numeri tarati.
function beginRun() {
  if (!game || game.phase !== 'setup' || !solo) return;
  restoreDefaults();
  applyOverrides(calibrationOverrides(game.scenario, game.calibration, CFG));
  startRun(game);
  startWorld(game.scenario, game.calibration);
  if (ST.paused) send({ cmd: 'pause', v: false });  // la run non parte in pausa
  closeSfida();
  renderStatus();
}

// «Annulla»: la run non viene valutata — si torna al setup con la stessa
// taratura (resetGame), la CFG torna vergine.
function abortRun() {
  if (!game || game.phase !== 'running') return;
  restoreDefaults();
  resetGame(game);
  renderSfida();
  renderStatus();
}

/* ---------- eventi (delega su #sfida-body: niente listener per bottone) ---------- */
function onBodyClick(e) {
  const card = e.target.closest('.sf-card');
  if (card) { selectScenario(card.dataset.id); return; }
  const btn = e.target.closest('button');
  if (!btn) return;
  if (btn.id === 'sf-start') beginRun();
  else if (btn.id === 'sf-close-run') closeSfida();
  else if (btn.id === 'sf-abort') abortRun();
  else if (btn.id === 'sf-retry') { resetGame(game); renderSfida(); }
  else if (btn.id === 'sf-menu') {
    resetGame(game); renderSfida();
    const cards = $('sfida-body').querySelector('.sf-cards');
    if (cards) cards.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

// Slider: aggiorna taratura + badge + budget SENZA ri-renderizzare il pannello
// (ricostruire il DOM a ogni input perderebbe il focus del drag in corso).
function onBodyInput(e) {
  const inp = e.target.closest('input[type=range][data-k]');
  if (!inp || !game || game.phase !== 'setup') return;
  const k = inp.dataset.k;
  setCalibration(game, { ...game.calibration, [k]: parseFloat(inp.value) });
  const badge = inp.parentElement.querySelector('.sf-slide-head b');
  if (badge) badge.textContent = fmtVal(k, game.calibration[k]);
  renderBudget();
}

export function wireSfida() {
  $('btn-sfida').onclick = toggleSfida;
  $('sfida-close').onclick = closeSfida;
  $('sfida').addEventListener('click', e => {   // tap fuori dal pannello chiude (mobile)
    if (e.target === $('sfida')) closeSfida();
  });
  $('sfida-body').addEventListener('click', onBodyClick);
  $('sfida-body').addEventListener('input', onBodyInput);
  renderStatus();
}

// hook di debug per i check headless (stesso pattern di window.__bioma)
window.__sfida = { state: () => game, isOpen: isSfidaOpen, isSolo: () => solo };