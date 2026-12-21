// Sfida (issue #14, #15, #16, #17): controller di gioco — modulo SOLO browser (DOM).
// Possiede lo stato di gioco (js/scenarios.js), la schermata di setup
// (scenario picker + slider di taratura), l'applicazione della taratura alla
// sim (override CFG + reset del mondo col seed dello scenario + tune delle
// popolazioni), il sampler ~1Hz, il timer della run — issue #15 — l'HUD live
// (armonia + gauge + shocks + popolazioni) e le valvole d'intervento
// (immigrazione + cibo d'emergenza, comandi host.js) — issue #16 — la
// progressione (sblocco scenari + best score in localStorage) e gli hints
// «cosa migliorare» nella schermata risultato (runHints, scenarios.js).
//
// La Sfida gira in modalità SOLO: la taratura muta la CFG di questo client e
// la simulazione vive nel browser (host.js). Con server la sim è remota e
// condivisa: il pannello si apre con un avviso e «Inizia» è disabilitato
// (la sandbox OBSERVA resta intatta).
//
// Nessun import da ui.js (dipendenza one-way: ui.js importa isSfidaOpen/
// closeSfida per la catena ESC) — nessun import circolare.
import { SCENARIOS, scenarioById, createGame, setCalibration, startRun, pushSample,
  endRun, resetGame, calibrationOverrides, isUnlocked, nextScenarioId, runHints } from './scenarios.js';
import { evalHarmony } from './harmony.js';
import { CFG, $ } from './config.js';
import { ST, preyCells, predCells, decCells, scavCells, foodList } from './state.js';
import { Cell, Food, spawnOnLand, spawnFoodOnLand } from './entities.js';
import { solo, send } from './net.js';

let game = null;            // { phase, scenario, calibration, samples, score } (scenarios.js)
let open = false;           // pannello visibile
let runT0 = 0;              // ST.simT all'avvio: elapsed = ST.simT - runT0 (tempo DI SIM)
let lastSample = 0;         // elapsed dell'ultimo campione pushato
let startCounts = null;     // popolazioni subito dopo il tune (verifica deterministica)
let liveHarmony = null;     // armonia live (stessa funzione del punteggio finale, sullo storico parziale)
const LIVE_MIN = 10;        // campioni minimi per mostrare l'armonia live (prima: punteggio privo di senso)

/* ---------- progressione (issue #16): sblozzi + record — localStorage ----------
   Persistenza per-browser della Sfida (solo mode): scenari superati (gate di
   sopravvivenza) e miglior armonia per scenario. Key separata dal save del
   mondo (bioma3d.save.v1): la progressione non tocca la sandbox. Load
   difensivo: dato corrotto/assente -> progressione vuota (mai crash). */
const PROG_KEY = 'bioma3d.sfida.v1';
function loadProgress() {
  const def = { passed: [], best: {} };
  try {
    const raw = typeof localStorage !== 'undefined' && localStorage.getItem(PROG_KEY);
    if (!raw) return def;
    const p = JSON.parse(raw) || {};
    const passed = Array.isArray(p.passed) ? p.passed.filter(id => scenarioById(id)) : [];
    const best = p.best && typeof p.best === 'object' && !Array.isArray(p.best) ? p.best : {};
    return { passed, best };
  } catch { return def; }
}
let progress = loadProgress();
function saveProgress() {
  try { localStorage.setItem(PROG_KEY, JSON.stringify(progress)); } catch {}
}
let lastResult = null;         // { record, unlockedId } dell'ultima run — li mostra viewEnded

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
    // armonia live: la stessa funzione del punteggio finale, sullo storico
    // accruing; i primi LIVE_MIN campioni la nascondono (valutazione priva di senso)
    liveHarmony = game.samples.length >= LIVE_MIN
      ? evalHarmony(game.samples, { species: game.scenario.specie, capPrey: game.calibration.capPrey })
      : null;
    renderStatus();
  }
  renderFast();             // clock/progress/pausa ogni frame (in pausa il clock congela)
  if (elapsed >= game.scenario.durata) finishRun();
}

// Fine run: punteggio (endRun) + ripristino dei default CFG (la run valutata è
// finita: la sim continua sotto l'equilibrio di osservazione) + valvola spenta
// (le intervizioni non filtrano nella sandbox) + progressione (issue #16:
// sblocco scenario successivo se il gate è superato, record armonia) + vista
// risultato.
function finishRun() {
  endRun(game);                 // { vivo, motivo, harmony }
  restoreDefaults();
  ST.immigrazione = 1;
  liveHarmony = null;
  const sid = game.scenario.id, h = game.score.harmony;
  const prev = progress.best[sid];
  const prevBest = prev && Number.isFinite(prev.totale) ? prev.totale : -1;
  const record = h.totale > prevBest;
  // Best score su OGNI run finita (i falliti si puniscono da soli col punteggio
  // basso: nessun gate separato sul record).
  if (record) progress.best[sid] = { totale: Math.round(h.totale) };
  let unlockedId = null;
  if (game.score.vivo && !progress.passed.includes(sid)) {
    progress.passed.push(sid);
    unlockedId = nextScenarioId(sid);   // il banner nomina il nuovo scenario (null sull'ultimo)
  }
  saveProgress();
  lastResult = { record, unlockedId };
  renderStatus();               // nasconde l'HUD live
  openSfida();                  // il risultato deve essere visto
  renderSfida();
  renderMode();                 // issue #17: pannello aperto (risultato) -> modalità Calibra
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
// Issue #16: card bloccate (🔒 — si sbloccano superando lo scenario precedente,
// isUnlocked) + badge del best armonia (★). Le card bloccate non sono
// selezionabili (guard in selectScenario/beginRun).
function scenarioCard(s, i) {
  const active = game && game.scenario.id === s.id;
  const unlocked = isUnlocked(s.id, progress.passed);
  const best = progress.best[s.id];
  const sp = s.specie.map(k => SPECIES_EMOJI[k]).join('');
  const m = s.modificatori;
  const bestBadge = best && Number.isFinite(best.totale)
    ? `<span class="sf-best" title="miglior armonia su questa run">★ ${best.totale}</span>` : '';
  const lock = unlocked ? '' :
    `<span class="sf-lock" title="Supera ${SCENARIOS[i - 1].name} (sopravvivenza) per sbloccare">🔒 Supera ${SCENARIOS[i - 1].name}</span>`;
  return `<button class="sf-card${active ? ' active' : ''}${unlocked ? '' : ' locked'}" data-id="${s.id}"${unlocked ? '' : ' aria-disabled="true"'}>
    <b>${s.name} <span class="sf-diff d${i}">${s.diff}</span>${bestBadge}</b>
    <span class="sf-desc">${s.desc}</span>
    <span class="sf-meta">${s.durata}s · ${sp} · seed #${s.seed}</span>
    <span class="sf-meta" title="pesi dei disturbanti: fuoco · epidemia · siccità">🔥×${m.fuoco} · 🦠×${m.epidemia} · 🌵×${m.siccita}</span>
    ${lock}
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
  const imm = ST.immigrazione;
  return `<div class="sf-sec">Run in corso — ${s.name}</div>
    <div class="sf-progress"><b>${el}s</b> / ${s.durata}s</div>
    <div class="sf-bar"><i style="width:${pct}%"></i></div>
    <div class="sf-pops">${popsHtml()}</div>
    <div class="sf-sec">Valvole live — intervieni sui disturbi</div>
    <div class="sf-slide">
      <div class="sf-slide-head"><span>🚶 Immigrazione</span><b id="sf-imm-badge">×${imm.toFixed(1)}</b></div>
      <input type="range" id="sf-imm" min="0" max="3" step="0.1" value="${imm}" aria-label="Immigrazione live">
      <div class="sf-range-hint">0 – 3 · moltiplicatore sui rate di respawn (si somma alla taratura)</div>
    </div>
    <div class="sf-actions">
      <button id="sf-cibo" class="sf-primary" title="Sgancia cibo vicino al branco (+60, fino alla riserva max)">☄ Cibo d'emergenza</button>
    </div>
    <div class="sf-sec">Ritmo</div>
    <div class="sf-actions">
      <button id="sf-pause-run">${ST.paused ? '▶ Riprendi' : '⏸ Pausa'}</button>
      ${[0.5, 1, 2, 4].map(v => `<button class="sf-preset${ST.speed === v ? ' active' : ''}" data-speed="${v}">${v}×</button>`).join('')}
    </div>
    <div class="sf-actions">
      <button id="sf-close-run" class="sf-primary">👁 Osserva il bioma</button>
      <button id="sf-abort" class="sf-danger">✕ Annulla la run</button>
    </div>
    <div class="sf-note">La run continua anche con questo pannello chiuso: l'HUD 🎯 in alto mostra
    armonia live, gauge, shocks e popolazioni (click per riaprire). Le valvole sono live:
    agiscono subito sulla sim (comandi host.js). <b>Spazio</b> pausa la simulazione e con
    essa il timer della run.</div>`;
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
  // Issue #16: badge record/sblocco + best della run + hints «cosa migliorare».
  const best = progress.best[s.id];
  const badges =
    (lastResult && lastResult.record ? '<span class="sf-record">🏆 Nuovo record!</span>' : '') +
    (lastResult && lastResult.unlockedId
      ? `<span class="sf-unlock">🔓 Sbloccato: ${scenarioById(lastResult.unlockedId).name}</span>` : '') +
    (best && Number.isFinite(best.totale)
      ? `<span class="sf-bestline">Record ${s.name}: ★ ${best.totale}</span>` : '');
  const hints = runHints(game);
  return `<div class="sf-sec">Risultato — ${s.name}</div>
    ${gate}
    ${badges}
    <div class="sf-score">Armonia <b>${Math.round(h.totale)}</b><span>/100</span></div>
    ${metric('Stabilità', h.stabilita)}
    ${metric('Rete viva', h.rete)}
    ${metric('Equilibrio trofico', h.equilibrio)}
    ${metric('Benessere', h.benessere)}
    ${hints.length ? `<div class="sf-sec">Cosa migliorare</div>
    <ul class="sf-hints">${hints.map(t => `<li>${t}</li>`).join('')}</ul>` : ''}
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
  renderMode();
}

export function closeSfida() {
  if (!open) return;
  open = false;
  $('sfida').classList.remove('show');
  renderMode();
}

export function toggleSfida() { if (open) closeSfida(); else openSfida(); }

// issue #17: la modalità di gioco è DERIVATA, non salvata — Calibra se il
// pannello è aperto O una run è in corso (la run continua in background con
// l'HUD anche col pannello chiuso), altrimenti Osserva. renderMode sincronizza
// i bottoni del toggle (.active) e la classe body.calibra (che nasconde i
// comandi sandbox che mutano il mondo). Chiamata da ogni transizione di stato.
function renderMode() {
  const calibra = open || !!(game && game.phase === 'running');
  $('mode-osserva').classList.toggle('active', !calibra);
  $('mode-calibra').classList.toggle('active', calibra);
  document.body.classList.toggle('calibra', calibra);
}

/* ---------- HUD live (issue #15): shocks + popolazioni + armonia ---------- */
const WX_ICON = { storm: '⛈️', rain: '🌧️', drought: '🏜️', heat: '🌡️' };
const POP_OF = { prey: preyCells, pred: predCells, dec: decCells, scav: scavCells };

// Ticker dei disturbi attivi: fuoco, celle infette, meteo in corso, evento
// preannunciato. Le notifiche "puntuali" restano alla cronaca (toast major:
// fuochi/epidemie/estinzioni — ui.js); qui c'è lo stato d'insieme, sempre visibile.
function shockHtml() {
  const out = [];
  if (ST.fire) out.push('<span title="Fuoco in corso">🔥</span>');
  let sick = 0;
  for (const c of preyCells) if (c.inf > 0) sick++;
  for (const c of predCells) if (c.inf > 0) sick++;
  if (sick > 0) out.push(`<span title="${sick} celle infette">🦠${sick}</span>`);
  if (ST.storm) out.push(`<span title="Meteo: ${ST.storm.type}">${WX_ICON[ST.storm.type] || '⛈️'}</span>`);
  if (ST.wxNext && ST.wxNext.soon) out.push(`<span title="${ST.wxNext.type} in arrivo">🌘</span>`);
  return out.join(' ');
}

// Contatori delle specie attive dello scenario + riserva di cibo (valvola cibo).
function popsHtml() {
  return game.scenario.specie.map(k => SPECIES_EMOJI[k] + POP_OF[k].length).join(' · ')
    + ' · 🌱' + foodList.length;
}

function setGauge(i, v) {
  const bar = $('sfida-g' + i), val = $('sfida-g' + i + 'v');
  if (!bar || !val) return;
  if (v == null) { bar.style.width = '0%'; val.textContent = '—'; }
  else { bar.style.width = Math.round(v) + '%'; val.textContent = String(Math.round(v)); }
}

// HUD completo: aggiornato a ogni campione ~1Hz (armonia/popolazioni/shocks
// cambiano lì). Nascosto fuori da 'running': il risultato vive nel pannello,
// non in un toast effimero.
function renderStatus() {
  const chip = $('sfidahud');
  if (!chip) return;
  if (game && game.phase === 'running') {
    chip.classList.add('show');
    $('sfida-name').textContent = '🎯 ' + game.scenario.name;
    $('sfida-shocks').innerHTML = shockHtml();
    $('sfida-pops').textContent = popsHtml();
    const h = liveHarmony;
    $('sfida-score').textContent = h ? String(Math.round(h.totale)) : '—';
    setGauge(0, h && h.stabilita); setGauge(1, h && h.rete);
    setGauge(2, h && h.equilibrio); setGauge(3, h && h.benessere);
    renderFast();
  } else chip.classList.remove('show');
}

// Clock/progress/pausa: ogni frame (economico — scrive solo i nodi cambiati).
// In pausa il clock congela col timer della run (è tempo di simulazione).
function renderFast() {
  if (!game || game.phase !== 'running') return;
  const el = Math.min(game.scenario.durata, Math.max(0, Math.floor(ST.simT - runT0)));
  const txt = el + '/' + game.scenario.durata + 's';
  const clock = $('sfida-clock');
  if (clock.textContent !== txt) clock.textContent = txt;
  const pct = Math.round((el / game.scenario.durata) * 100) + '%';
  const prog = $('sfida-prog');
  if (prog.style.width !== pct) prog.style.width = pct;
  const pb = $('sfida-hud-pause');
  const t = ST.paused ? '▶' : '⏸';
  if (pb.textContent !== t) pb.textContent = t;
}

/* ---------- azioni ---------- */
// Card scenario cliccata in setup: scenario nuovo -> taratura ai default
// (i tarabili cambiano tra scenario, non ha senso portarli over). Le card
// bloccate (issue #16) non hanno effetto: il 🔒 della card spiega come sbloccare.
function selectScenario(id) {
  if (!isUnlocked(id, progress.passed)) return;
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
  if (!isUnlocked(game.scenario.id, progress.passed)) return;   // guard difensiva (issue #16)
  restoreDefaults();
  applyOverrides(calibrationOverrides(game.scenario, game.calibration, CFG));
  startRun(game);
  startWorld(game.scenario, game.calibration);
  ST.immigrazione = 1;      // valvola live spenta (il 'seed' l'ha già fatta via resetSim — esplicito per leggibilità)
  liveHarmony = null;
  if (ST.paused) send({ cmd: 'pause', v: false });  // la run non parte in pausa
  closeSfida();
  renderStatus();
  renderMode();   // issue #17: esplicito — run in corso, il toggle resta su Calibra anche col pannello chiuso
}

// «Annulla»: la run non viene valutata — si torna al setup con la stessa
// taratura (resetGame), la CFG torna vergine, le valvole si spengono (non
// filtrano nella sandbox di osservazione).
function abortRun() {
  if (!game || game.phase !== 'running') return;
  restoreDefaults();
  ST.immigrazione = 1;
  liveHarmony = null;
  resetGame(game);
  renderSfida();
  renderStatus();
  renderMode();   // issue #17: il pannello è ancora aperto (vista setup) -> modalità Calibra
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
  // valvole + ritmo (solo in run): i comandi passano da host.js (stesso motore
  // di solo e server); la UI si aggiorna in place (niente ri-render: il drag
  // dell'eventuale slider in corso non perderebbe il focus).
  else if (btn.id === 'sf-cibo' && game && game.phase === 'running') {
    send({ cmd: 'cibo', v: 60 });       // cibo vicino al branco (host.js)
    renderStatus();                     // la riserva 🌱 dell'HUD si aggiorna subito
  }
  else if (btn.id === 'sf-pause-run' && game && game.phase === 'running') {
    send({ cmd: 'pause', v: !ST.paused });
    btn.textContent = ST.paused ? '▶ Riprendi' : '⏸ Pausa';
  }
  else if (btn.dataset.speed && game && game.phase === 'running') {
    send({ cmd: 'speed', v: parseFloat(btn.dataset.speed) });
    for (const b of btn.parentElement.querySelectorAll('button[data-speed]'))
      b.classList.toggle('active', b === btn);
  }
}

// Slider: aggiorna taratura + badge + budget SENZA ri-renderizzare il pannello
// (ricostruire il DOM a ogni input perderebbe il focus del drag in corso).
// #sf-imm è la valvola live (issue #15): comando host.js, badge in place.
function onBodyInput(e) {
  const inp = e.target.closest('input[type=range]');
  if (!inp || !game) return;
  if (inp.id === 'sf-imm') {
    if (game.phase !== 'running') return;
    const v = parseFloat(inp.value);
    send({ cmd: 'immigrazione', v });
    const badge = $('sf-imm-badge');
    if (badge) badge.textContent = '×' + v.toFixed(1);
    return;
  }
  const k = inp.dataset.k;
  if (!k || game.phase !== 'setup') return;
  setCalibration(game, { ...game.calibration, [k]: parseFloat(inp.value) });
  const badge = inp.parentElement.querySelector('.sf-slide-head b');
  if (badge) badge.textContent = fmtVal(k, game.calibration[k]);
  renderBudget();
}

export function wireSfida() {
  // issue #17: il toggle segmentato sostituisce il pill #btn-sfida — «Calibra»
  // apre il pannello, «Osserva» lo chiude. Durante una run il click su
  // «Osserva» è un no-op sicuro (closeSfida esce subito se il pannello è già
  // chiuso, e la run continua in background con l'HUD); dalla vista setup
  // chiude il pannello e i comandi sandbox tornano visibili.
  $('mode-calibra').onclick = openSfida;
  $('mode-osserva').onclick = closeSfida;
  $('sfida-close').onclick = closeSfida;
  $('sfida').addEventListener('click', e => {   // tap fuori dal pannello chiude (mobile)
    if (e.target === $('sfida')) closeSfida();
  });
  $('sfida-body').addEventListener('click', onBodyClick);
  $('sfida-body').addEventListener('input', onBodyInput);
  // HUD live: click (fuori dal tasto pausa) apre il pannello valvole; il tasto
  // pausa invia il comando e ferma la propagazione (non apre il pannello).
  $('sfidahud').addEventListener('click', e => {
    if (!e.target.closest('#sfida-hud-pause')) openSfida();
  });
  $('sfida-hud-pause').onclick = e => {
    e.stopPropagation();
    send({ cmd: 'pause', v: !ST.paused });
    renderStatus();
  };
  renderStatus();
  renderMode();   // issue #17: stato iniziale — Osserva attivo, body.calibra assente (sandbox intatta)
}

// hook di debug per i check headless (stesso pattern di window.__bioma):
// send espone i comandi host.js per verificare valvole/shock senza UI intermediaria;
// progress espone sblozzi/record (issue #16) per le asserzioni di stato.
window.__sfida = { state: () => game, isOpen: isSfidaOpen, isSolo: () => solo, send, progress: () => progress };