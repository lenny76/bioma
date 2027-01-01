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
import { SCENARIOS, createGame, setCalibration, startRun, pushSample,
  endRun, resetGame, calibrationOverrides, isUnlocked, nextScenarioId } from './scenarios.js';
import { evalHarmony } from './harmony.js';
import { CFG } from './config.js';
import { restoreDefaults, applyOverrides } from './sfida-cfg.js';
import { loadProgress, saveProgress } from './sfida-progress.js';
import { SPECIES_EMOJI, fmtVal, budgetText, viewSetup, viewRunning, viewEnded } from './sfida-views.js';
import { $ } from './dom.js';
import { ST, preyCells, predCells, decCells, scavCells, foodList } from './state.js';
import { Cell, Food, spawnOnLand, spawnFoodOnLand } from './entities.js';
import { solo, send } from './net.js';
import { closePanelsOnMobile } from './ui-panel-sync.js';
import { t as tt, onLangChange } from './i18n.js';
import { rememberFocus, focusModal, restoreFocus } from './a11y.js';

let game = null;            // { phase, scenario, calibration, samples, score } (scenarios.js)
let open = false;           // pannello visibile
let runT0 = 0;              // ST.simT all'avvio: elapsed = ST.simT - runT0 (tempo DI SIM)
let lastSample = 0;         // elapsed dell'ultimo campione pushato
let startCounts = null;     // popolazioni subito dopo il tune (verifica deterministica)
let liveHarmony = null;     // armonia live (stessa funzione del punteggio finale, sullo storico parziale)
const LIVE_MIN = 10;        // campioni minimi per mostrare l'armonia live (prima: punteggio privo di senso)

let progress = loadProgress();         // { passed, best } — persistito da sfida-progress.js

let lastResult = null;         // { record, unlockedId } dell'ultima run — li mostra viewEnded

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
  saveProgress(progress);
  lastResult = { record, unlockedId };
  renderStatus();               // nasconde l'HUD live
  openSfida();                  // il risultato deve essere visto
  renderSfida();
  renderMode();                 // issue #17: pannello aperto (risultato) -> modalità Calibra
}

// "Budget" live della taratura: lo stato di partenza risultante (solo lettura,
// aggiornato a ogni input degli slider senza ri-renderizzare il pannello).
function renderBudget() {
  const el = $('sfida-budget');
  if (!el || !game) return;
  el.textContent = budgetText(game.calibration);
}

/* ---------- rendering + transizioni di vista ---------- */
function renderSfida() {
  const body = $('sfida-body');
  if (!body) return;
  if (!game) game = createGame(SCENARIOS[0].id);   // prima apertura: Prativa
  body.innerHTML = game.phase === 'running'
    ? viewRunning(game, runT0, ST.simT, ST.paused, ST.speed, ST.immigrazione, popsHtml())
    : game.phase === 'ended' ? viewEnded(game, progress, lastResult) : viewSetup(game, progress, solo);
  if (game.phase === 'setup') renderBudget();
}

export function isSfidaOpen() { return open; }

export function openSfida() {
  if (open) return;
  closePanelsOnMobile();
  rememberFocus($('sfida'));
  open = true;
  renderSfida();
  $('sfida').classList.add('show');
  $('sfida').scrollTop = 0;
  renderMode();
  focusModal($('sfida'));
}

export function closeSfida() {
  if (!open) return;
  open = false;
  $('sfida').classList.remove('show');
  renderMode();
  restoreFocus($('sfida'));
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
  $('mode-osserva').setAttribute('aria-pressed', String(!calibra));
  $('mode-calibra').setAttribute('aria-pressed', String(calibra));
  document.body.classList.toggle('calibra', calibra);
}

/* ---------- HUD live (issue #15): shocks + popolazioni + armonia ---------- */
const WX_ICON = { storm: '⛈️', rain: '🌧️', drought: '🏜️', heat: '🌡️' };
const POP_OF = { prey: preyCells, pred: predCells, dec: decCells, scav: scavCells };

// Ticker dei disturbi attivi: fuoco, celle infette, meteo in corso, evento
// preannunciato. Le notifiche "puntuali" restano alla cronaca (toast major:
// fuochi/epidemie/estinzioni — ui.js); qui c'è lo stato d'insieme, sempre visibile.
const WX_KEYS = { storm: 'wx.storm', rain: 'wx.rain', drought: 'wx.drought', heat: 'wx.heat' };
function wxLabel(type) { return tt(WX_KEYS[type] || 'wx.storm'); }
function shockHtml() {
  const out = [];
  if (ST.fire) out.push('<span title="' + tt('sfida.shock.fire') + '">🔥</span>');
  let sick = 0;
  for (const c of preyCells) if (c.inf > 0) sick++;
  for (const c of predCells) if (c.inf > 0) sick++;
  if (sick > 0) out.push(`<span title="${tt('sfida.shock.sick', { n: sick })}">🦠${sick}</span>`);
  if (ST.storm) out.push(`<span title="${tt('sfida.shock.wx', { wx: wxLabel(ST.storm.type) })}">${WX_ICON[ST.storm.type] || '⛈️'}</span>`);
  if (ST.wxNext && ST.wxNext.soon) out.push(`<span title="${tt('sfida.shock.incoming', { wx: wxLabel(ST.wxNext.type) })}">🌘</span>`);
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
  const pTxt = ST.paused ? '▶' : '⏸';
  if (pb.textContent !== pTxt) pb.textContent = pTxt;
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
    btn.textContent = ST.paused ? '▶ ' + tt('sfida.resume') : '⏸ ' + tt('sfida.pause');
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
onLangChange(() => {
  if (open) renderSfida();
  renderStatus();
});

window.__sfida = { state: () => game, isOpen: isSfidaOpen, isSolo: () => solo, send, progress: () => progress };