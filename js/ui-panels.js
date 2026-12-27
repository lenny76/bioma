// Pannelli laterali: scheda cellula (click su cella) e scheda zona (click su
// suolo/acqua). Condividono lo stesso nodo DOM #cellpanel: panelCell e panelZone
// sono mutuamente esclusivi (aprire l'uno azzera l'altro).
import { CFG, WATER_Y } from './config.js';
import { $ } from './dom.js';
import { ST } from './state.js';
import { nearestRiverDist } from './terrain.js';
import { vegTrees, vegRocks, vegBushes, vegGrass, vegFlowers, vegReeds } from './scene.js';
import { infectChanceFor } from './entities.js';
import { WX_NAME } from './ui-wx.js';
import { registerPanel, closeOtherPanels } from './ui-panel-sync.js';

/* ---------- pannello info cellula (click): riquadro a lato, la sim continua ---------- */
let panelCell = null, panelAcc = 0;
const KIND_LABEL = { prey: '🟢 PREDA', pred: '🔴 PREDATORE', dec: '🟤 DECOMPOSITORE', scav: '🟠 NECROFAGO' };
// panelAcc = ora: il primo refresh live parte ~250ms dopo l'apertura (niente double-render)
export function openCellPanel(cell) {
  closeOtherPanels('cell');
  panelZone = null;               // la cellula vince sulla scheda zona
  panelCell = cell; panelAcc = performance.now(); renderCellPanel();
}
export function closeCellPanel() { panelCell = null; $('cellpanel').classList.remove('show'); }
export function isCellPanelOpen() { return !!panelCell; }
export function tickCellPanel(now) {
  if (panelCell && now - panelAcc >= 250) { panelAcc = now; renderCellPanel(); }
}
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
  const riverD = nearestRiverDist(c.x, c.z);     // #11: distanza esatta dal fiume più vicino
  body.innerHTML =
    '<div class="ebar" title="energia"><i style="width:' + pct.toFixed(1) + '%"></i></div>' +
    '<div class="row"><span>energia</span><b>' + c.energy.toFixed(0) + ' / ' + maxE + '</b></div>' +
    (!c.isPred && !c.isDec && !c.isScav && Number.isFinite(c.stam)
      ? '<div class="row"><span>🏃 stamina</span><b style="color:' +
        (c.stam < 0.35 ? '#e8a33a' : 'inherit') + '">' + Math.round(c.stam * 100) + '%</b></div>' : '') +
    '<div class="row"><span>velocità</span><b>' + c.t.speed.toFixed(1) + '</b></div>' +
    '<div class="row"><span>dimensione</span><b>' + c.t.size.toFixed(2) + '</b></div>' +
    '<div class="row"><span>senso</span><b>' + c.t.sense.toFixed(0) + '</b></div>' +
    '<div class="row"><span>efficienza</span><b>' + c.t.eff.toFixed(2) + '</b></div>' +
    (c.isPred
      ? '<div class="row"><span>🐺 aggressività</span><b>' + (c.t.agg || 1).toFixed(2) + '</b></div>' +
        '<div class="row"><span>🗺 territorio</span><b>' + (c.t.terr || 1).toFixed(2) + '</b></div>'
      : (!c.isDec && !c.isScav
        ? '<div class="row"><span>🐇 timidezza</span><b>' + (c.t.tim || 1).toFixed(2) + '</b></div>' +
          '<div class="row"><span>👥 branco</span><b>' + (c.t.herd || 1).toFixed(2) + '</b></div>' : '')) +
    '<div class="row"><span>🛡 resistenza</span><b>' + (c.t.res || 0).toFixed(2) +
    ' <span style="color:#5d8f88">(×' + infectChanceFor(c.t.res).toFixed(3) + '/vicino)</span></b></div>' +
    (c.inf > 0 ? '<div class="row"><span>🦠 stato</span><b style="color:#8aff4a">infetta</b></div>' : '') +
    (c.handle > 0 ? '<div class="row"><span>🍖 stato</span><b style="color:#e8a33a">in elaborazione ' + c.handle.toFixed(1) + 's</b></div>' : '') +
    // #10: età/maxAge — ambra quando la cella è senile (> 75% della vita)
    (c.t.maxAge > 0 ? '<div class="row"><span>⏳ età</span><b style="color:' +
    (c.age >= 0.75 * c.t.maxAge ? '#e8a33a' : 'inherit') + '">' + c.age.toFixed(0) + 's / ' +
    c.t.maxAge.toFixed(0) + 's' + (c.age >= 0.75 * c.t.maxAge ? ' · senile' : '') + '</b></div>' : '') +
    // #11: sete — riga sopra seekAt: "assetata" + distanza reale dal fiume più vicino
    (c.thirst > CFG.water.seekAt ? '<div class="row"><span>💧 sete</span><b style="color:#e8a33a">assetata' +
    (isFinite(riverD) ? ' · fiume a ' + Math.round(riverD) + 'u' : ' · nessun fiume') + '</b></div>' : '') +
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
  closeOtherPanels('cell');
  panelCell = null;               // la zona e la cellula non sono mai aperte insieme
  panelZone = info;
  renderZonePanel();
}
export function closeZonePanel() {
  panelZone = null;
  if (!panelCell) $('cellpanel').classList.remove('show');
}
export function isZonePanelOpen() { return !!panelZone; }
// unico nodo DOM #cellpanel per cellula e zona: il closer condiviso azzera entrambi
registerPanel('cell', () => { closeCellPanel(); closeZonePanel(); });
function renderZonePanel() {
  const info = panelZone;
  if (!info) return;
  $('cellpanel').classList.add('show');
  const title = $('cellpanel-title'), body = $('cellpanel-body');
  const x = Math.round(info.x), z = Math.round(info.z);
  const riverTxt = info.riparian ? 'banda riparia'
    : isFinite(info.riverDist) ? 'a ' + Math.round(info.riverDist) + 'u' : 'nessun fiume';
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
    '<div class="row"><span>suolo</span><b>' +
      ((info.rainMem || 0) > 0.25 ? 'bagnato (' + Math.round(info.rainMem * 100) + '%)'
        : (info.droughtMem || 0) > 0.25 ? 'arido (' + Math.round(info.droughtMem * 100) + '%)' : 'normale') +
    '</b></div>' +
    '<div class="row"><span>vegetazione (' + VEG_R + 'u)</span><b>🌲 ' + trees + ' · 🪨 ' + rocks + '</b></div>' +
    '<div class="row stack"><span>sottobosco</span><b>🌳 ' + bushes + ' · 🌾 ' + grass +
    ' · 🌷 ' + flowers + ' · 🎋 ' + reeds + '</b></div>' +
    '<div class="row"><span>coordinate</span><b>x ' + x + ' · z ' + z + '</b></div>' +
    '<div class="note">cibo: ' + info.season.replace(/^[^ ]+ /, '') + ' ×' + info.seasonFoodMul.toFixed(2) +
    ' · ' + wxTxt + ' ×' + info.wxFoodMul.toFixed(2) + '<br>✕ o ESC per chiudere</div>';
}
