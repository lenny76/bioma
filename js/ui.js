// HUD (statistiche, grafico), controlli, interazione e wiring della UI.
// I pannelli (cronaca, mini-mappa/follow, scheda cella/zona, dashboard
// evolativa, legenda griglia) vivono in moduli ui-*.js separati.
import * as THREE from 'three';
import { DAY_LEN } from './config.js';
import { $ } from './dom.js';
import { ST, preyCells, predCells, decCells, scavCells, foodList, popHistory } from './state.js';
import { camera, renderer, worldGroup, terrain, water, ribbonMeshes } from './scene.js';
import { pickCellAt } from './views.js';
import { zoneInfo } from './inspect.js';
import { send, connected, solo } from './net.js';
import { VERSION } from './version.js';
import { isSfidaOpen, closeSfida, toggleSfida } from './sfida.js';
import { wxName } from './ui-wx.js';
import { t, onLangChange } from './i18n.js';
import { rememberFocus, focusModal, restoreFocus } from './a11y.js';
import { toast } from './ui-toast.js';
import { toggleChron, closeChron, updateChron, isChronOpen } from './ui-chron.js';
import { drawMinimap, toggleFollow, updateFollow } from './ui-minimap.js';
import { openCellPanel, closeCellPanel, openZonePanel, closeZonePanel,
  tickCellPanel, isCellPanelOpen, isZonePanelOpen } from './ui-panels.js';
import { closeEvolve, toggleEvolve, isEvolveOpen, tickEvolvePanel, wireEvolveUI } from './ui-evolve.js';
import { cycleGrid } from './ui-grid.js';
import { closePanelsOnMobile } from './ui-panel-sync.js';
import { togglePhoto, isPhotoMode } from './photo.js';

// API pubblica storica di ui.js (main.js e i check usano questi nomi)
export { toast };
export { toggleChron, closeChron, updateChron };
export { drawMinimap, toggleFollow, updateFollow };
export { openCellPanel, closeCellPanel, openZonePanel, closeZonePanel };
export { closeEvolve, toggleEvolve };
export { cycleGrid };

/* cache textContent: updateHUD gira a 60fps ma la maggior parte dei campi
   cambia raramente — scrivere solo al cambio evita ~20 mutazioni DOM/frame
   (invalidazione stile/layout inutile). Le chiavi sono gli id. */
const _txt = new Map();
function setTxt(id, v) {
  const s = String(v);
  if (_txt.get(id) !== s) { _txt.set(id, s); $(id).textContent = s; }
}

/* ---------- HUD ---------- */
export function updateHUD() {
  setTxt('stat-prey', preyCells.length);
  setTxt('stat-pred', predCells.length);
  setTxt('stat-dec', decCells.length);
  setTxt('stat-scav', scavCells.length);
  setTxt('stat-food', foodList.length);
  setTxt('stat-gen', ST.generation);
  setTxt('stat-mut', ST.mutations);
  setTxt('stat-kills', ST.kills);
  setTxt('stat-starve', ST.starved);
  setTxt('stat-storm', ST.storms);
  setTxt('stat-fire', ST.fires);
  let sick = 0;
  for (const c of preyCells) if (c.inf > 0) sick++;
  for (const c of predCells) if (c.inf > 0) sick++;
  setTxt('stat-sick', sick);
  // meteo + fuoco: entrambi gli eventi attivi, altrimenti 'sereno'. Se un evento
  // è in calendario (telegraph) e nessun evento è attivo, annuncia l'arrivo con
  // il countdown (secondi di simulazione alla scadenza).
  const parts = [];
  if (ST.storm) parts.push(wxName(ST.storm.type));
  if (ST.fire) parts.push('🔥 ' + t('events.label.fire'));
  if (!ST.storm && ST.wxNext) {
    const left = Math.max(0, Math.ceil(ST.wxNext.at - ST.simT));
    const nm = wxName(ST.wxNext.type).replace(/^[^\p{L}\p{N}]+/u, '');
    parts.push(t('wx.incoming', { wx: nm, s: left }));
  }
  setTxt('stat-weather', parts.length ? parts.join(' · ') : t('wx.clear'));
  setTxt('stat-seed', '🌱 #' + ST.seed);
  // stato del mondo: collegato al server / solo (locale) / non collegato
  const netState = solo ? 'solo' : connected ? 'ok' : 'bad';
  if (lastNet !== netState) {
    lastNet = netState;
    const el = $('stat-net');
    el.textContent = solo ? t('net.local') : connected ? t('net.online') : t('net.offline');
    el.className = solo || connected ? 'net-ok' : 'net-bad';
  }
  setTxt('btn-pause', ST.paused ? '▶ ' + t('btn.resume') : '⏸ ' + t('btn.pause'));
  syncSpeedFromServer();   // il server è la fonte di verità per speed/paused
  refreshLoadBtn();
  const a = ST.avg || {};
  setTxt('stat-avg-prey', a.preySpeed !== undefined
    ? `${a.preySpeed.toFixed(1)} · ${a.preyEff.toFixed(1)} · ${a.preySize.toFixed(1)} · 🛡${(a.preyRes || 0).toFixed(2)}` : '–');
  setTxt('stat-avg-pd', a.predSpeed !== undefined
    ? `${a.predSpeed.toFixed(1)} · ${a.predEff.toFixed(1)} · ${a.decSpeed.toFixed(1)} · 🛡${(a.predRes || 0).toFixed(2)}` : '–');
  const dayT = (ST.simT / DAY_LEN) % 1;
  const hh = ((dayT * 24) + 6) % 24;
  setTxt('stat-clock',
    String(Math.floor(hh)).padStart(2, '0') + ':' + String(Math.floor((hh % 1) * 60)).padStart(2, '0'));
  // sparkline: un campione al secondo, non uno per frame (~110s di storia utile).
  // Il canvas si ridisegna SOLO quando i dati cambiano (prima: clear+stroke a
  // 60fps su un grafico che aggiorna a 1Hz); il reset del mondo (popHistory
  // svuotato) richiama il redraw via il confronto della lunghezza.
  const now = performance.now();
  let sparkNew = false;
  if (now - histLast >= 1000) {
    histLast = now;
    popHistory.push(preyCells.length, predCells.length);
    if (popHistory.length > 220) popHistory.splice(0, 2);
    sparkNew = true;
  }
  if (sparkNew || popHistory.length !== sparkLen) { sparkLen = popHistory.length; drawSpark(); }
  // pannello cellula: aggiornamento live ~4/s mentre la simulazione continua
  tickCellPanel(now);
  // dashboard evolativa: ridisegno live ~4/s finché è aperta (dati a 1 Hz)
  tickEvolvePanel(now);
  updateChron();   // toast major + lista del pannello (se aperto)
}
let histLast = 0;
let sparkLen = -1;   // -1: al primo frame disegna comunque (canvas vuoto, come prima)
let lastNet = null;
function drawSpark() {
  const cv = $('spark'), ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, cv.width, cv.height);
  const n = popHistory.length / 2;
  if (n > 1) {
    let mx = 10;
    for (let i = 0; i < popHistory.length; i += 2) mx = Math.max(mx, popHistory[i]);
    for (let line = 0; line < 2; line++) {
      ctx.beginPath();
      ctx.strokeStyle = line === 0 ? '#4df0c0' : '#ff5d8f';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < n; i++) {
        const v = popHistory[i * 2 + line];
        const x = (i / (n - 1)) * cv.width;
        const y = cv.height - (v / mx) * (cv.height - 6) - 3;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
  }
}

/* ---------- FPS (EMA sul frame time, scritto ~1/s) ---------- */
let fpsEma = 60, fpsAcc = 0;
export function updateFPS(rawDt) {
  if (rawDt > 0) fpsEma += (1 / rawDt - fpsEma) * 0.08;
  fpsAcc += rawDt;
  if (fpsAcc >= 1) { fpsAcc = 0; $('stat-fps').textContent = Math.round(fpsEma); }
}

/* ---------- velocità: slider + preset sincronizzati ---------- */
export function syncSpeedUI() {
  $('speed').value = ST.speed;
  document.querySelectorAll('#controls .preset').forEach(b =>
    b.classList.toggle('active', parseFloat(b.dataset.speed) === ST.speed));
}
export function setSpeed(v) { ST.speed = v; syncSpeedUI(); send({ cmd: 'speed', v }); }
// il server può riportare una velocità diversa (es. dopo reload finestra): riallinea la UI
let lastSpeedUI = null;
export function syncSpeedFromServer() {
  if (lastSpeedUI !== ST.speed) { lastSpeedUI = ST.speed; syncSpeedUI(); }
}

/* ---------- persistenza (il mondo vive sul server: save/reload via comandi) ---------- */
function refreshLoadBtn() { $('btn-load').disabled = !ST.saved; }
export function doSave() {
  send({ cmd: 'save' });
  refreshLoadBtn();   // in solo ST.saved e' aggiornato subito: abilita Carica senza aspettare il prossimo HUD
  const b = $('btn-save');
  b.classList.add('flash');
  setTimeout(() => b.classList.remove('flash'), 600);
  toast('💾 ' + (solo ? t('toast.saved.local') : t('toast.saved.server')));
}
export function doLoad() {
  send({ cmd: 'reload' });
  ST.followCell = null;
  closeCellPanel();
  toast('📂 ' + (solo ? t('toast.loaded.local') : t('toast.loaded.server')));
}

/* ---------- pausa / controlli ---------- */
export function togglePause() {
  ST.paused = !ST.paused;
  setTxt('btn-pause', ST.paused ? '▶ ' + t('btn.resume') : '⏸ ' + t('btn.pause'));
  send({ cmd: 'pause', v: ST.paused });
}
function syncSeedAria() {
  const el = $('stat-seed');
  if (el) el.setAttribute('aria-label', t('seed.aria'));
}
onLangChange(() => { updateHUD(); syncSeedAria(); });
export function wireUI() {
  /* versione build (statica: scripts/set-version.mjs la rigenera a ogni dev/build)
     in HUD e in cima al modale istruzioni (su mobile il sottotitolo HUD è nascosto) */
  $('stat-version').textContent = 'v' + VERSION;
  const ovVer = $('overlay-ver');
  if (ovVer) ovVer.textContent = 'Bioma 3D · v' + VERSION;
  $('btn-pause').onclick = togglePause;
  $('speed').oninput = e => setSpeed(parseFloat(e.target.value));
  document.querySelectorAll('#controls .preset').forEach(b => {
    b.onclick = () => setSpeed(parseFloat(b.dataset.speed));
  });
  $('btn-food').onclick = () => send({ cmd: 'food' });
  $('btn-pred').onclick = () => send({ cmd: 'pred' });
  $('btn-scav').onclick = () => send({ cmd: 'scav' });
  $('btn-storm').onclick = () => send({ cmd: 'storm' });
  $('btn-fire').onclick = () => send({ cmd: 'fire' });
  $('btn-disease').onclick = () => send({ cmd: 'disease' });
  $('btn-follow').onclick = toggleFollow;
  $('btn-grid').onclick = cycleGrid;
  /* dashboard evolativa: pulsante, chiusura e tab (delega in ui-evolve.js) */
  wireEvolveUI();
  $('btn-chron').onclick = toggleChron;
  $('chronpanel-close').onclick = closeChron;
  /* menu comandi mobile: pill ☰ apre/chiude la foglia; dopo il tap su un'azione
     la foglia si chiude da sola (è un menu, non una toolbar) — lo slider no.
     Aprendo il menu si chiudono i pannelli mobile (non coprano i comandi). */
  const syncMenuBtn = () => {
    const btn = $('btn-menu');
    if (!btn) return;
    const open = $('bottombar').classList.contains('menu-open');
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', t(open ? 'btn.menu.close' : 'btn.menu.open'));
    btn.title = t(open ? 'btn.menu.close' : 'btn.menu.open');
  };
  $('btn-menu').onclick = () => {
    const open = $('bottombar').classList.toggle('menu-open');
    if (open) closePanelsOnMobile();
    syncMenuBtn();
  };
  syncMenuBtn();
  /* riduci/espandi i pannelli su mobile: il tasto ▾ lascia solo la barra titolo */
  const wireFold = (panelId, btnId) => {
    const panel = $(panelId), btn = $(btnId);
    if (!panel || !btn) return;
    btn.setAttribute('aria-expanded', 'true');
    btn.onclick = e => {
      e.stopPropagation();
      const collapsed = panel.classList.toggle('is-collapsed');
      btn.textContent = collapsed ? '▸' : '▾';
      btn.title = t(collapsed ? 'panel.expand' : 'panel.collapse');
      btn.setAttribute('aria-label', btn.title);
      btn.setAttribute('aria-expanded', String(!collapsed));
    };
  };
  wireFold('cellpanel', 'cellpanel-fold');
  wireFold('evolvepanel', 'evolvepanel-fold');
  wireFold('chronpanel', 'chronpanel-fold');
  $('controls').addEventListener('click', e => {
    if ($('bottombar').classList.contains('menu-open') && e.target.closest('button')) {
      $('bottombar').classList.remove('menu-open');
      syncMenuBtn();
    }
  });
  $('btn-reset').onclick = () => {
    ST.followCell = null;                  // la cellula seguita è stata distrutta dal reset
    closeCellPanel();                      // idem per il pannello info
    closeZonePanel();                      // e per la scheda zona (il seed cambia mondo)
    send({ cmd: 'reset' });
    updateHUD(); drawMinimap();
    toast('↺ ' + t('toast.newWorld'));
  };
  $('btn-save').onclick = doSave;
  $('btn-load').onclick = doLoad;
  refreshLoadBtn();
  const copySeedLink = async () => {   // click sul seed: copia in clipboard
    const link = location.origin + location.pathname + '?seed=' + ST.seed;
    try { await navigator.clipboard.writeText(link); toast('🌱 ' + t('toast.linkCopied', { seed: ST.seed })); }
    catch { toast('🌱 ' + t('toast.linkFallback', { seed: ST.seed, url: link })); }
  };
  const seedEl = $('stat-seed');
  seedEl.onclick = copySeedLink;
  // issue #46: il seed è raggiungibile e attivabile da tastiera
  seedEl.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); copySeedLink(); }
  });
  syncSeedAria();
  /* issue #17: guida a tab (🌍 Bioma / 🎯 Sfida). La tab di partenza dipende dalla
     modalità corrente (body.calibra = pannello Sfida aperto o run in corso): in
     Calibra si aprono le regole del gioco, in Osserva la descrizione dell'ecosistema.
     Gli helper vivono dentro wireUI per condividere lo scope con l'handler keydown
     (H / ? aprono e chiudono la guida). */
  function setHelpTab(tab) {
    const bioma = tab === 'bioma';
    $('ov-bioma').style.display = bioma ? '' : 'none';
    $('ov-sfida').style.display = bioma ? 'none' : '';
    $('ov-tab-bioma').classList.toggle('active', bioma);
    $('ov-tab-sfida').classList.toggle('active', !bioma);
    $('ov-tab-bioma').setAttribute('aria-selected', String(bioma));
    $('ov-tab-sfida').setAttribute('aria-selected', String(!bioma));
    $('ov-tab-bioma').tabIndex = bioma ? 0 : -1;
    $('ov-tab-sfida').tabIndex = bioma ? -1 : 0;
    $('overlay').scrollTop = 0;   // la tab nuova parte dall'alto
  }
  function openHelp() {
    closePanelsOnMobile();
    setHelpTab(document.body.classList.contains('calibra') ? 'sfida' : 'bioma');
    rememberFocus($('overlay'));
    $('overlay').classList.add('show');
    focusModal($('overlay'));
  }
  function closeHelp() {
    if (!$('overlay').classList.contains('show')) return;
    $('overlay').classList.remove('show');
    restoreFocus($('overlay'));
  }
  function toggleHelp() {
    if ($('overlay').classList.contains('show')) closeHelp();
    else openHelp();
  }
  $('btn-help').onclick = toggleHelp;
  $('ov-tab-bioma').onclick = () => setHelpTab('bioma');
  $('ov-tab-sfida').onclick = () => setHelpTab('sfida');
  /* issue #46: tab della guida con frecce (pattern ARIA tabs) */
  const ovTabs = document.querySelector('.ov-tabs');
  if (ovTabs) ovTabs.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    let next = $('ov-tab-bioma').classList.contains('active') ? 'sfida' : 'bioma';
    if (e.key === 'Home') next = 'bioma';
    else if (e.key === 'End') next = 'sfida';
    setHelpTab(next);
    $(next === 'bioma' ? 'ov-tab-bioma' : 'ov-tab-sfida').focus();
  });
  $('btn-close-help').onclick = closeHelp;
  /* tap fuori dal pannello (backdrop) chiude: su mobile non c'è ESC */
  $('overlay').addEventListener('click', e => {
    if (e.target === $('overlay')) closeHelp();
  });
  $('cellpanel-close').onclick = () => { closeCellPanel(); closeZonePanel(); };

  /* click: 1° una cellula (pannello cella — priorità, nessuna regressione);
     altrimenti ispezione del terreno (issue #5): suolo/acqua sono mesh di scene
     (fuori da worldGroup) → secondo raycast su terreno + mare + nastri fiume. */
  const ray = new THREE.Raycaster();
  let downX = 0, downY = 0;
  renderer.domElement.addEventListener('pointerdown', e => { downX = e.clientX; downY = e.clientY; });
  renderer.domElement.addEventListener('pointerup', e => {
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
    const nx = (e.clientX / innerWidth) * 2 - 1, ny = -(e.clientY / innerHeight) * 2 + 1;
    ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
    const hits = ray.intersectObjects(worldGroup.children, true);
    for (const h of hits) {
      const cell = pickCellAt(h);      // istanziate -> instanceId; legacy -> userData.cell
      if (cell) { openCellPanel(cell); return; }
    }
    // suolo nudo / acqua: la scheda zona vince su tutto tranne le celle
    const ghits = ray.intersectObjects([terrain, water, ...ribbonMeshes], false);
    if (ghits.length) openZonePanel(zoneInfo(ghits[0].point.x, ghits[0].point.z));
  });

  /* tastiera (issue #46: rispetta i controlli nativi e le modali) */
  addEventListener('keydown', e => {
    if (e.repeat) return;  // tiene premuto un tasto: nessuna ripetizione (es. Space che lampeggia la pausa)
    const tgt = e.target;
    const tag = tgt && tgt.tagName;
    const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || (tgt && tgt.isContentEditable);
    // modalità foto: P entra/esce, ESC esce; gli altri tasti mondo restano muti
    if (e.code === 'KeyP' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (!typing) {
        e.preventDefault();
        togglePhoto();
        return;
      }
    }
    if (isPhotoMode()) {
      if (e.code === 'Escape') { e.preventDefault(); togglePhoto(false); }
      return;
    }
    if (e.ctrlKey && e.code === 'KeyS') { e.preventDefault(); doSave(); return; }  // salva, non il save del browser
    if (e.code === 'Escape') {
      if (isSfidaOpen()) closeSfida();                 // o il pannello Sfida (issue #14)
      else if (isCellPanelOpen()) closeCellPanel();     // chiude il pannello info cellula
      else if (isZonePanelOpen()) closeZonePanel();     // o la scheda ispezione terreno
      else if (isEvolveOpen()) closeEvolve();           // o la dashboard evolativa
      else if (isChronOpen()) closeChron();             // o la cronaca
      else if ($('bottombar').classList.contains('menu-open')) {  // o il menu mobile
        $('bottombar').classList.remove('menu-open'); syncMenuBtn();
      }
      else closeHelp();                                 // o la guida
      return;
    }
    // campi/select: lascia agire la tastiera nativa (frecce, spazio, digitazione)
    if (typing) return;
    // modale aperta: solo H/? (chiude/riapre la guida), niente scorciatoie globali
    const modalOpen = $('overlay').classList.contains('show') || isSfidaOpen();
    if (modalOpen) {
      if (e.code === 'KeyH' || e.key === '?') toggleHelp();
      return;
    }
    if (e.code === 'Space') {
      // su un controllo focusato lo Spazio attiva il controllo nativo
      const onControl = tgt && tgt.closest && tgt.closest('button, input, select, textarea, a, [role="button"]');
      if (!onControl) { e.preventDefault(); togglePause(); }
      return;
    }
    if (e.code === 'KeyF') toggleFollow();
    else if (e.code === 'KeyS') send({ cmd: 'storm' });
    else if (e.code === 'KeyH' || e.key === '?') toggleHelp();   // issue #17: anche «?» (Shift+/)
    else if (e.code === 'KeyG') cycleGrid();
    else if (e.code === 'KeyE') toggleEvolve();
    else if (e.code === 'KeyC') toggleChron();
    else if (e.code === 'KeyK') toggleSfida();                  // issue #46: pannello Sfida da tastiera
  });
}
