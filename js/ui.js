// HUD (statistiche, grafico, mini-mappa), controlli, interazione, camera-follow
import { $, WORLD, DAY_LEN, rand, clamp, CFG, WATER_Y } from './config.js';
import { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses, popHistory } from './state.js';
import { rivers, heightAt, onTerrainChanged, riverDistAt } from './terrain.js';
import { camera, controls, renderer, worldGroup, terrain, water, ribbonMeshes, vegTrees, vegRocks, vegBushes, vegGrass, vegFlowers, vegReeds } from './scene.js';
import { pickCellAt } from './views.js';
import { zoneInfo, GRID_LABELS, GRID_QUOTA_COLORS, gridColorMoisture, gridColorFood } from './inspect.js';
import { gridCycle } from './gridinspect.js';
import { send, connected, solo } from './net.js';
import { infectChanceFor } from './entities.js';
import { EVOLVE_SPECIES, EVOLVE_TRAITS, traitRange, traitStats, traitTrend, histogram, evolveHistory } from './evolve.js';
import { chronAll, chronVersion, chronArrived } from './chronicle.js';
import * as THREE from 'three';
import { VERSION } from './version.js';
import { isSfidaOpen, closeSfida } from './sfida.js';

/* nomi dei tipi di meteo (HUD) */
const WX_NAME = { storm: '⛈️ Tempesta', rain: '🌧️ Pioggia', drought: '🌵 Siccità', heat: '🔥 Caldo' };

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
  if (ST.storm) parts.push(WX_NAME[ST.storm.type] || '⛈️ Tempesta');
  if (ST.fire) parts.push('🔥 Fuoco');
  if (!ST.storm && ST.wxNext) {
    const left = Math.max(0, Math.ceil(ST.wxNext.at - ST.simT));
    const em = (WX_NAME[ST.wxNext.type] || '⛈️ Tempesta').split(' ')[0];
    parts.push(em + ' in arrivo ~' + left + 's');
  }
  setTxt('stat-weather', parts.length ? parts.join(' · ') : 'sereno');
  setTxt('stat-seed', '🌱 #' + ST.seed);
  // stato del mondo: collegato al server / solo (locale) / non collegato
  const netState = solo ? 'solo' : connected ? 'ok' : 'bad';
  if (lastNet !== netState) {
    lastNet = netState;
    const el = $('stat-net');
    el.textContent = solo ? 'locale' : connected ? 'collegato' : 'non collegato';
    el.className = solo || connected ? 'net-ok' : 'net-bad';
  }
  setTxt('btn-pause', ST.paused ? '▶ Via' : '⏸ Pausa');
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
  if (panelCell && now - panelAcc >= 250) { panelAcc = now; renderCellPanel(); }
  // dashboard evolativa: ridisegno live ~4/s finché è aperta (dati a 1 Hz)
  if (evolveOpen && now - evolvePanelAcc >= 250) { evolvePanelAcc = now; drawEvolve(); }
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

/* ---------- toast feedback ---------- */
let toastT = null;
export function toast(msg, ms = 1800) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), ms);
}

/* ---------- cronaca del bioma (📜 / tasto C) ----------
   Pannello in basso a sinistra: record cumulativi + registro eventi (ultimo
   sopra). Toast separati per gli eventi major (fuoco, epidemia, estinzione):
   il toast di feedback (#toast) è a vocazione singola, qui la pila serve. */
let chronOpen = false;
let chronSeenVer = -1;     // ridisegno la lista solo quando l'anello cambia
let chronLastId = 0;       // ultima voce "vista": i toast sono solo per le più nuove
let chronInit = false;     // primo payload di rete = storia, nessun toast
export function toggleChron() {
  chronOpen = !chronOpen;
  $('chronpanel').classList.toggle('show', chronOpen);
  $('btn-chron').classList.toggle('active', chronOpen);
  if (chronOpen) { chronSeenVer = -1; updateChron(); }
}
export function closeChron() {
  if (!chronOpen) return;
  chronOpen = false;
  $('chronpanel').classList.remove('show');
  $('btn-chron').classList.remove('active');
}
/* timestamp di gioco: giorno + orologio (stesso offset del clock HUD) */
function chronStamp(t) {
  const day = Math.floor(t / DAY_LEN) + 1;
  const hh = (((t / DAY_LEN) % 1) * 24 + 6) % 24;
  return 'g' + day + ' ' + String(Math.floor(hh)).padStart(2, '0') + ':' + String(Math.floor((hh % 1) * 60)).padStart(2, '0');
}
function chronToast(e) {
  const box = $('chrontoasts');
  const d = document.createElement('div');
  d.className = 'ct';
  d.textContent = e.icon + ' ' + e.text;
  box.appendChild(d);
  while (box.children.length > 3) box.firstChild.remove();
  requestAnimationFrame(() => d.classList.add('show'));
  setTimeout(() => { d.classList.remove('show'); setTimeout(() => d.remove(), 300); }, 4200);
}
export function updateChron() {
  const ring = chronAll();
  // toast: primo payload di rete adottato in silenzio (storia); in solo il
  // registro parte vuoto e ogni voce major successiva sale a toast
  if (!chronInit && chronArrived()) { chronInit = true; chronLastId = ring.length ? ring[ring.length - 1].id : 0; }
  for (const e of ring) if (e.id > chronLastId) { chronLastId = e.id; if (e.major) chronToast(e); }
  if (!chronOpen) return;
  const v = chronVersion();
  if (v === chronSeenVer) return;
  chronSeenVer = v;
  $('chron-records').textContent = '⛈ ' + ST.storms + ' · 🔥 ' + ST.fires +
    ' · 🧬 gen ' + ST.generation + ' · 🧪 ' + ST.mutations;
  let html = '';
  for (let i = ring.length - 1; i >= 0; i--) {
    const e = ring[i];
    html += '<div class="ce' + (e.major ? ' major' : '') + '"><b>' + chronStamp(e.t) + '</b><span>' + e.icon + ' ' + e.text + '</span></div>';
  }
  $('chron-list').innerHTML = html || '<div class="ce"><b>—</b><span>niente di registrato ancora</span></div>';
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
  const b = $('btn-save');
  b.classList.add('flash');
  setTimeout(() => b.classList.remove('flash'), 600);
  toast(solo ? '💾 Bioma salvato nel browser' : '💾 Bioma salvato sul server');
}
export function doLoad() {
  send({ cmd: 'reload' });
  ST.followCell = null;
  closeCellPanel();
  toast(solo ? '📂 Bioma ricaricato dal browser' : '📂 Bioma ricaricato dal server');
}

/* ---------- mini-mappa ---------- */
const mm = $('minimap'), mctx = mm.getContext('2d');
const MMW = 140;
let mmBg = null;
// cambio seed: il background della mini-mappa (heightmap + fiumi) va ridisegnato
onTerrainChanged(() => { mmBg = null; });
function buildMinimapBg() {
  const S = 35;
  const off = document.createElement('canvas');
  off.width = off.height = S;
  const c = off.getContext('2d');
  for (let iy = 0; iy < S; iy++) for (let ix = 0; ix < S; ix++) {
    const x = (ix / (S - 1) - 0.5) * 2 * WORLD, z = (iy / (S - 1) - 0.5) * 2 * WORLD;
    const h = heightAt(x, z);
    c.fillStyle = h < -1.5 ? '#16334d' : h < 0.2 ? '#7a6a4e' : h < 4 ? '#3d7a38' : h < 7 ? '#2a5a2a' : '#6a7078';
    c.fillRect(ix, iy, 1, 1);
  }
  mmBg = off;
}
export function drawMinimap() {
  if (!mmBg) buildMinimapBg();
  mctx.drawImage(mmBg, 0, 0, MMW, MMW);
  const w2m = p => [(p.x / (WORLD * 2) + 0.5) * MMW, (p.z / (WORLD * 2) + 0.5) * MMW];
  mctx.strokeStyle = 'rgba(80,180,230,.8)'; mctx.lineWidth = 1.2;
  for (const pts of rivers) {
    mctx.beginPath();
    pts.forEach((p, i) => { const [mx, my] = w2m(p); i ? mctx.lineTo(mx, my) : mctx.moveTo(mx, my); });
    mctx.stroke();
  }
  const dot = (arr, color, r) => {
    mctx.fillStyle = color;
    for (const c of arr) { const [mx, my] = w2m(c); mctx.fillRect(mx - r/2, my - r/2, r, r); }
  };
  dot(foodList, '#9dff6a', 2);
  for (const k of carcasses) { const [mx, my] = w2m(k); mctx.fillStyle = '#6a4a30'; mctx.fillRect(mx-1.5, my-1.5, 3, 3); }
  dot(preyCells, '#4df0c0', 3);
  dot(predCells, '#ff5d8f', 3);
  dot(decCells, '#c8a050', 3);
  dot(scavCells, '#f08a3c', 3);
  // malati: puntini verdi sopra prede/predatori infette (stato, non tipo)
  mctx.fillStyle = '#8aff4a';
  for (const c of preyCells) if (c.inf > 0) { const [mx, my] = w2m(c); mctx.fillRect(mx - 2, my - 2, 4, 4); }
  for (const c of predCells) if (c.inf > 0) { const [mx, my] = w2m(c); mctx.fillRect(mx - 2, my - 2, 4, 4); }
  const [cx, cy] = w2m(camera.position);
  mctx.strokeStyle = '#ffffff'; mctx.lineWidth = 1.5;
  mctx.beginPath();
  mctx.moveTo(cx, cy);
  mctx.lineTo(cx + (camera.position.x - controls.target.x) / (WORLD * 2) * 600, cy + (camera.position.z - controls.target.z) / (WORLD * 2) * 600);
  mctx.stroke();
  mctx.strokeStyle = 'rgba(255,255,255,.9)'; mctx.lineWidth = 1;
  mctx.beginPath(); mctx.arc(cx, cy, 3, 0, Math.PI * 2); mctx.stroke();
}

/* ---------- camera follow ---------- */
function pickFollowCell() {
  const pool = preyCells.length ? preyCells : decCells;
  ST.followCell = pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
}
export function toggleFollow() {
  ST.followMode = !ST.followMode;
  if (ST.followMode) {
    ST.followOffset = camera.position.clone().sub(controls.target);
    if (ST.followOffset.length() > 300) ST.followOffset.setLength(300);
    pickFollowCell();
  } else ST.followCell = null;
  $('btn-follow').textContent = ST.followMode ? '🎥 Segui ✓' : '🎥 Segui';
}
/* vettori riusati dal follow (updateFollow gira a 60fps: niente allocazioni
   per frame — clone()/new Vector3 erano 2-3 oggetti/frame in modalità follow) */
const _folT = new THREE.Vector3(), _folWant = new THREE.Vector3();
const _folDefOff = new THREE.Vector3(0, 25, 25);
export function updateFollow(dt) {
  if (!ST.followMode) return;
  let c = ST.followCell;
  if (!c || c.dead) { pickFollowCell(); c = ST.followCell; }
  if (!c) { toggleFollow(); return; }
  // posizione renderizzata (rx/rz in solo: la cellula disegnata è lì, non x/z)
  const fx = c.rx !== undefined ? c.rx : c.x;
  const fz = c.rz !== undefined ? c.rz : c.z;
  _folT.set(fx, heightAt(fx, fz) + 4, fz);
  controls.target.lerp(_folT, 1 - Math.pow(0.02, dt));
  _folWant.copy(_folT).add(ST.followOffset || _folDefOff);
  camera.position.lerp(_folWant, 1 - Math.pow(0.05, dt));
}

/* ---------- pannello info cellula (click): riquadro a lato, la sim continua ---------- */
let panelCell = null, panelAcc = 0;
const KIND_LABEL = { prey: '🟢 PREDA', pred: '🔴 PREDATORE', dec: '🟤 DECOMPOSITORE', scav: '🟠 NECROFAGO' };
// panelAcc = ora: il primo refresh live parte ~250ms dopo l'apertura (niente double-render)
export function openCellPanel(cell) { panelCell = cell; panelAcc = performance.now(); renderCellPanel(); }
export function closeCellPanel() { panelCell = null; $('cellpanel').classList.remove('show'); }
function renderCellPanel() {
  const c = panelCell;
  if (!c) return;
  $('cellpanel').classList.add('show');
  const title = $('cellpanel-title'), body = $('cellpanel-body');
  if (c.dead) {
    title.innerHTML = '<span class="swatch" style="background:hsl(' + c.t.hue + ',70%,45%)"></span>' + (KIND_LABEL[c.kind] || 'Cellula');
    body.innerHTML = '<div class="dead">☠ la cellula è morta</div>' +
      '<div class="note">tratti al momento della morte:<br>vel ' + c.t.speed.toFixed(1) + ' · size ' + c.t.size.toFixed(2) +
      ' · eff ' + c.t.eff.toFixed(2) + '</div>';
    return;
  }
  const maxE = c.isPred ? CFG.predSplitEnergy : c.isScav ? CFG.scavSplit : c.isDec ? CFG.decSplit : CFG.splitEnergy;
  const pct = Math.max(0, Math.min(100, (c.energy / maxE) * 100));
  title.innerHTML = '<span class="swatch" style="background:hsl(' + c.t.hue + ',85%,60%)"></span>' + (KIND_LABEL[c.kind] || 'Cellula');
  const a = ST.avg || {};
  const riverD = riverDistAt(c.x, c.z);          // #11: distanza dal fiume più vicino (Infinity = fuori zona)
  body.innerHTML =
    '<div class="ebar" title="energia"><i style="width:' + pct.toFixed(1) + '%"></i></div>' +
    '<div class="row"><span>energia</span><b>' + c.energy.toFixed(0) + ' / ' + maxE + '</b></div>' +
    '<div class="row"><span>velocità</span><b>' + c.t.speed.toFixed(1) + '</b></div>' +
    '<div class="row"><span>dimensione</span><b>' + c.t.size.toFixed(2) + '</b></div>' +
    '<div class="row"><span>senso</span><b>' + c.t.sense.toFixed(0) + '</b></div>' +
    '<div class="row"><span>efficienza</span><b>' + c.t.eff.toFixed(2) + '</b></div>' +
    '<div class="row"><span>🛡 resistenza</span><b>' + (c.t.res || 0).toFixed(2) +
    ' <span style="color:#5d8f88">(×' + infectChanceFor(c.t.res).toFixed(3) + '/vicino)</span></b></div>' +
    (c.inf > 0 ? '<div class="row"><span>🦠 stato</span><b style="color:#8aff4a">infetta</b></div>' : '') +
    (c.handle > 0 ? '<div class="row"><span>🍖 stato</span><b style="color:#e8a33a">in elaborazione ' + c.handle.toFixed(1) + 's</b></div>' : '') +
    // #10: età/maxAge — ambra quando la cella è senile (> 75% della vita)
    (c.t.maxAge > 0 ? '<div class="row"><span>⏳ età</span><b style="color:' +
    (c.age >= 0.75 * c.t.maxAge ? '#e8a33a' : 'inherit') + '">' + c.age.toFixed(0) + 's / ' +
    c.t.maxAge.toFixed(0) + 's' + (c.age >= 0.75 * c.t.maxAge ? ' · senile' : '') + '</b></div>' : '') +
    // #11: sete — riga sopra seekAt: "assetata" + distanza dal fiume più vicino
    (c.thirst > CFG.water.seekAt ? '<div class="row"><span>💧 sete</span><b style="color:#e8a33a">assetata' +
    (isFinite(riverD) ? ' · fiume a ' + Math.round(riverD) + 'u' : ' · nessun fiume vicino') + '</b></div>' : '') +
    '<div class="note">media bioma: vel prede ' + (a.preySpeed || 0).toFixed(1) + ' · eff prede ' +
    (a.preyEff || 0).toFixed(2) + ' · eff pred ' + (a.predEff || 0).toFixed(2) + '<br>' +
    '✕ o ESC per chiudere</div>';
}

/* ---------- pannello info ZONA (click su suolo/acqua): riusa #cellpanel ----------
   Stesso linguaggio visivo (righe .row/.note) e lo stesso nodo DOM: con la zona
   aperta panelCell è null, quindi il refresh live 250ms del pannello cellula non
   entra in conflitto. I dati arrivano da zoneInfo() (inspect.js, headless):
   nessuna round-trip al server — funziona in solo mode e nel single-file. */
let panelZone = null;
const TERRA_EMOJI = { sommersa: '🌊', spiaggia: '🏖️', piana: '🌿', collina: '⛰️', monte: '🏔️' };
const VEG_R = 40;   // raggio del conteggio vegetazione nella scheda

/* conta gli elementi di arr (x,z piatti) entro r dal punto */
function countNear(arr, x, z, r) {
  const r2 = r * r; let n = 0;
  for (let i = 0; i < arr.length; i += 2) {
    const dx = arr[i] - x, dz = arr[i + 1] - z;
    if (dx * dx + dz * dz <= r2) n++;
  }
  return n;
}
export function openZonePanel(info) {
  panelCell = null;               // la zona e la cellula non sono mai aperte insieme
  panelZone = info;
  renderZonePanel();
}
export function closeZonePanel() {
  panelZone = null;
  if (!panelCell) $('cellpanel').classList.remove('show');
}
function renderZonePanel() {
  const info = panelZone;
  if (!info) return;
  $('cellpanel').classList.add('show');
  const title = $('cellpanel-title'), body = $('cellpanel-body');
  const x = Math.round(info.x), z = Math.round(info.z);
  const riverTxt = info.riparian ? 'banda riparia'
    : isFinite(info.riverDist) ? 'a ' + Math.round(info.riverDist) + 'u' : '—';
  const wxTxt = info.wxType ? (WX_NAME[info.wxType] || info.wxType) : 'sereno';
  if (info.water) {
    // scheda acqua: profondità relativa al pelo d'acqua (WATER_Y)
    title.innerHTML = '<span class="swatch" style="background:#3aa0c8"></span>🌊 Acqua';
    body.innerHTML =
      '<div class="row"><span>profondità</span><b>' + info.depth.toFixed(1) + 'u sotto il pelo</b></div>' +
      '<div class="row"><span>fiume</span><b>' + riverTxt + '</b></div>' +
      '<div class="row"><span>coordinate</span><b>x ' + x + ' · z ' + z + '</b></div>' +
      '<div class="note">il terreno qui sta a ' + info.h.toFixed(1) +
      ' (pelo dell\'acqua ' + WATER_Y.toFixed(1) + ')<br>✕ o ESC per chiudere</div>';
    return;
  }
  const trees = countNear(vegTrees, info.x, info.z, VEG_R);
  const rocks = countNear(vegRocks, info.x, info.z, VEG_R);
  // issue #4: il sottobosco completo (cespugli/erba/fiori/canne) nella scheda
  const bushes = countNear(vegBushes, info.x, info.z, VEG_R);
  const grass = countNear(vegGrass, info.x, info.z, VEG_R);
  const flowers = countNear(vegFlowers, info.x, info.z, VEG_R);
  const reeds = countNear(vegReeds, info.x, info.z, VEG_R);
  title.innerHTML = '<span class="swatch" style="background:#9dff6a"></span>' +
    (TERRA_EMOJI[info.heightClass] || '🌍') + ' Zona · ' + info.heightClass;
  body.innerHTML =
    '<div class="row"><span>quota</span><b>' + info.h.toFixed(1) + ' · ' + info.heightClass + '</b></div>' +
    '<div class="row"><span>bioma</span><b>' + info.biome + ' (' + info.moisture.toFixed(2) + ')</b></div>' +
    '<div class="row"><span>fiume</span><b>' + riverTxt + '</b></div>' +
    '<div class="row"><span>cibo (' + info.foodR + 'u)</span><b>' + info.food + ' · ' + info.foodLabel + '</b></div>' +
    '<div class="row"><span>crescita cibo</span><b>×' + info.foodMul.toFixed(2) + '</b></div>' +
    '<div class="row"><span>vegetazione (' + VEG_R + 'u)</span><b>🌲 ' + trees + ' · 🪨 ' + rocks + '</b></div>' +
    '<div class="row stack"><span>sottobosco</span><b>🌳 ' + bushes + ' · 🌾 ' + grass +
    ' · 🌷 ' + flowers + ' · 🎋 ' + reeds + '</b></div>' +
    '<div class="row"><span>coordinate</span><b>x ' + x + ' · z ' + z + '</b></div>' +
    '<div class="note">cibo: ' + info.season.replace(/^[^ ]+ /, '') + ' ×' + info.seasonFoodMul.toFixed(2) +
    ' · ' + wxTxt + ' ×' + info.wxFoodMul.toFixed(2) + '<br>✕ o ESC per chiudere</div>';
}

/* ---------- dashboard evolativa (issue #7) ----------
   Toggle: pulsante 📈 / tasto E (✕ o ESC chiudono). Il campionamento vive in
   main.js (1 Hz → evolveHistory, effimero: si azzera da solo al cambio di
   mondo via seed/tempo sim). Qui solo lettura: tab specie/tratto, banda
   p25–p75 + linea p50 su asse fisso (= clamp di mutazione, grafici
   confrontabili), istogramma della popolazione attuale, trend Δp50.
   Ridisegno ~4/s finché aperto (stesso linguaggio del pannello cellula). */
let evolveOpen = false;
let evolveSpecies = 'prey', evolveTrait = 'speed';
let evolvePanelAcc = 0;

const evolveCells = () => evolveSpecies === 'prey' ? preyCells
  : evolveSpecies === 'pred' ? predCells
  : evolveSpecies === 'scav' ? scavCells : decCells;

export function openEvolve() {
  evolveOpen = true;
  $('btn-evolve').classList.add('active');
  $('evolvepanel').classList.add('show');
  renderEvolveTabs();
  drawEvolve();
  toast('📈 Dashboard evolativa — E per chiudere');
}
export function closeEvolve() {
  if (!evolveOpen) return;
  evolveOpen = false;
  $('btn-evolve').classList.remove('active');
  $('evolvepanel').classList.remove('show');
}
export function toggleEvolve() { evolveOpen ? closeEvolve() : openEvolve(); }

function renderEvolveTabs() {
  $('evolve-tabs-species').innerHTML = EVOLVE_SPECIES.map(s =>
    '<button data-sp="' + s.key + '" class="' + (s.key === evolveSpecies ? 'active' : '') + '">' + s.label + '</button>').join('');
  $('evolve-tabs-traits').innerHTML = EVOLVE_TRAITS.map(t =>
    '<button data-tr="' + t.key + '" class="' + (t.key === evolveTrait ? 'active' : '') + '">' + t.label + '</button>').join('');
}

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
  ctx.fillStyle = '#5d8f88'; ctx.font = '9px sans-serif';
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
    ? '<div class="row"><span>n</span><b>' + st.n + '</b></div>' +
      '<div class="row"><span>p25 · p50 · p75</span><b>' + f(st.p25) + ' · ' + f(st.p50) + ' · ' + f(st.p75) + '</b></div>' +
      '<div class="row"><span>media</span><b>' + f(st.mean) + '</b></div>'
    : '<div class="row"><span>n</span><b>0</b></div>';
  if (tr) {
    const rel = tr.delta / (hi - lo);            // ∆ relativo al range: soglia ↑/↓/→
    const arrow = rel > 0.005 ? '↑' : rel < -0.005 ? '↓' : '→';
    const col = rel > 0.005 ? '#7ff5d2' : rel < -0.005 ? '#ff8fa3' : '#9fd8cf';
    const win = Math.round(tr.t1 - tr.t0);       // finestra reale dei campioni con dati
    html += '<div class="row"><span>Δp50 finestra (' + win + 's)</span><b style="color:' + col + '">' +
      (tr.delta >= 0 ? '+' : '') + tr.delta.toFixed(3) + ' ' + arrow + '</b></div>' +
      '<div class="note">p50 ' + f(tr.first) + ' → ' + f(tr.last) + '</div>';
  }
  html += '<div class="note">asse = clamp mutazione [' + f(lo) + ', ' + f(hi) + '] · banda p25–p75 · linea p50 · istogramma popolazione attuale<br>E o ✕ per chiudere</div>';
  return html;
}

/* ---------- modalità griglia d'ispezione (issue #5, estensione opzionale) ----------
   Toggle pulsante/tasto G: cicla off → umidità → quota → cibo → off (la mesh
   vive in gridinspect.js). La legenda (#gridlegend, in basso a sinistra) mostra
   la scala colori della modalità attiva — stesse etichette della scheda zona. */
const hexCss = c => '#' + c.toString(16).padStart(6, '0');
const gridLegendRow = (c, label) =>
  '<div><span class="dot" style="background:' + hexCss(c) + ';color:' + hexCss(c) + '"></span>' + label + '</div>';
const GRID_BTN = { umidita: 'Umidità', quota: 'Quota', cibo: 'Cibo' };

function renderGridLegend(m) {
  let html = '<div class="gl-title">' + GRID_LABELS[m] + ' <span class="gl-key">G per cambiare</span></div>';
  if (m === 'umidita') {
    html += gridLegendRow(gridColorMoisture(0), 'arido') +
      gridLegendRow(gridColorMoisture(0.5), 'sub-umido') +
      gridLegendRow(gridColorMoisture(1), 'umido');
  } else if (m === 'quota') {
    for (const k of ['sommersa', 'spiaggia', 'piana', 'collina', 'monte']) {
      html += gridLegendRow(GRID_QUOTA_COLORS[k], k);
    }
  } else {
    html += gridLegendRow(gridColorFood(0), 'assente') +
      gridLegendRow(gridColorFood(1), 'scarso') +
      gridLegendRow(gridColorFood(5), 'moderato') +
      gridLegendRow(gridColorFood(9), 'abbondante');
  }
  $('gridlegend').innerHTML = html;
}

export function cycleGrid() {
  const m = gridCycle();
  const btn = $('btn-grid');
  if (m === null) {
    btn.textContent = '🗺 Griglia';
    btn.classList.remove('active');
    $('gridlegend').classList.remove('show');
    toast('🗺 Griglia d\'ispezione: off');
    return;
  }
  btn.textContent = '🗺 ' + GRID_BTN[m];
  btn.classList.add('active');
  renderGridLegend(m);
  $('gridlegend').classList.add('show');
  toast('🗺 ' + GRID_LABELS[m] + ' — G per la prossima');
}

/* ---------- pausa / controlli ---------- */
export function togglePause() {
  ST.paused = !ST.paused;
  setTxt('btn-pause', ST.paused ? '▶ Via' : '⏸ Pausa');
  send({ cmd: 'pause', v: ST.paused });
}
export function wireUI() {
  /* versione build (statica: scripts/set-version.mjs la rigenera a ogni dev/build) */
  $('stat-version').textContent = 'v' + VERSION;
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
  /* dashboard evolativa: pulsante + tab (delega: i tab sono rebuildati a ogni
     cambio, niente listener per bottone) */
  $('btn-evolve').onclick = toggleEvolve;
  $('evolvepanel-close').onclick = closeEvolve;
  $('btn-chron').onclick = toggleChron;
  $('chronpanel-close').onclick = closeChron;
  /* menu comandi mobile: pill ☰ apre/chiude la foglia; dopo il tap su un'azione
     la foglia si chiude da sola (è un menu, non una toolbar) — lo slider no */
  $('btn-menu').onclick = () => $('bottombar').classList.toggle('menu-open');
  $('controls').addEventListener('click', e => {
    if ($('bottombar').classList.contains('menu-open') && e.target.closest('button')) {
      $('bottombar').classList.remove('menu-open');
    }
  });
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
  $('btn-reset').onclick = () => {
    ST.followCell = null;                  // la cellula seguita è stata distrutta dal reset
    closeCellPanel();                      // idem per il pannello info
    closeZonePanel();                      // e per la scheda zona (il seed cambia mondo)
    send({ cmd: 'reset' });
    updateHUD(); drawMinimap();
    toast('↺ Nuovo mondo — seed casuale');
  };
  $('btn-save').onclick = doSave;
  $('btn-load').onclick = doLoad;
  refreshLoadBtn();
  $('stat-seed').onclick = async () => {   // click sul seed: copia in clipboard
    const link = location.origin + location.pathname + '?seed=' + ST.seed;
    try { await navigator.clipboard.writeText(link); toast('🌱 Link copiato — seed #' + ST.seed + ' · valido al primo avvio del server'); }
    catch { toast('🌱 Link per seed #' + ST.seed + ': ' + link); }
  };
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
    $('overlay').scrollTop = 0;   // la tab nuova parte dall'alto
  }
  function openHelp() {
    setHelpTab(document.body.classList.contains('calibra') ? 'sfida' : 'bioma');
    $('overlay').classList.add('show');
  }
  function toggleHelp() {
    if ($('overlay').classList.contains('show')) $('overlay').classList.remove('show');
    else openHelp();
  }
  $('btn-help').onclick = toggleHelp;
  $('ov-tab-bioma').onclick = () => setHelpTab('bioma');
  $('ov-tab-sfida').onclick = () => setHelpTab('sfida');
  $('btn-close-help').onclick = () => $('overlay').classList.remove('show');
  /* tap fuori dal pannello (backdrop) chiude: su mobile non c'è ESC */
  $('overlay').addEventListener('click', e => {
    if (e.target === $('overlay')) $('overlay').classList.remove('show');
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

  /* tastiera */
  addEventListener('keydown', e => {
    if (e.repeat) return;  // tiene premuto un tasto: nessuna ripetizione (es. Space che lampeggia la pausa)
    if (e.ctrlKey && e.code === 'KeyS') { e.preventDefault(); doSave(); return; }  // salva, non il save del browser
    if (e.code === 'Space') { e.preventDefault(); togglePause(); }
    else if (e.code === 'Escape') {
      if (isSfidaOpen()) closeSfida();                 // o il pannello Sfida (issue #14)
      else if (panelCell) closeCellPanel();               // chiude il pannello info cellula
      else if (panelZone) closeZonePanel();          // o la scheda ispezione terreno
      else if (evolveOpen) closeEvolve();            // o la dashboard evolativa
      else if (chronOpen) closeChron();              // o la cronaca
      else if ($('bottombar').classList.contains('menu-open')) $('bottombar').classList.remove('menu-open');  // o il menu mobile
      else $('overlay').classList.remove('show');    // o la guida
    }
    else if (e.code === 'KeyF') toggleFollow();
    else if (e.code === 'KeyS') send({ cmd: 'storm' });
    else if (e.code === 'KeyH' || e.key === '?') toggleHelp();   // issue #17: anche «?» (Shift+/)
    else if (e.code === 'KeyG') cycleGrid();
    else if (e.code === 'KeyE') toggleEvolve();
    else if (e.code === 'KeyC') toggleChron();
  });
}
