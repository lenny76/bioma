// Pannelli laterali: scheda cellula (click su cella) e scheda zona (click su
// suolo/acqua). Condividono lo stesso nodo DOM #cellpanel: panelCell e panelZone
// sono mutuamente esclusivi (aprire l'uno azzera l'altro).
import { CFG, WATER_Y } from './config.js';
import { $ } from './dom.js';
import { ST } from './state.js';
import { nearestRiverDist } from './terrain.js';
import { vegTrees, vegRocks, vegBushes, vegGrass, vegFlowers, vegReeds } from './scene.js';
import { infectChanceFor } from './entities.js';
import { wxName } from './ui-wx.js';
import { registerPanel, closeOtherPanels } from './ui-panel-sync.js';
import { t, tr, onLangChange } from './i18n.js';

/* ---------- pannello info cellula (click): riquadro a lato, la sim continua ---------- */
let panelCell = null, panelAcc = 0;
const KIND_LABEL = { prey: '🟢 PREDA', pred: '🔴 PREDATORE', dec: '🟤 DECOMPOSITORE', scav: '🟠 NECROFAGO' };
const KIND_KEY = { prey: 'panel.cell.prey', pred: 'panel.cell.pred', dec: 'panel.cell.dec', scav: 'panel.cell.scav' };
const KIND_ICON = { prey: '🟢 ', pred: '🔴 ', dec: '🟤 ', scav: '🟠 ' };
function kindLabel(kind) {
  return (KIND_ICON[kind] || '') + t(KIND_KEY[kind] || 'panel.cell');
}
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
    title.innerHTML = '<span class="swatch" style="background:hsl(' + c.t.hue + ',70%,45%)"></span>' + kindLabel(c.kind);
    body.innerHTML = '<div class="dead">✕ ' + t('panel.dead') + '</div>' +
      '<div class="note">' + t('panel.deadTraits') + '<br>' + t('panel.deadVel') + ' ' + c.t.speed.toFixed(1) +
      ' · ' + t('panel.deadSize') + ' ' + c.t.size.toFixed(2) +
      ' · ' + t('panel.deadEff') + ' ' + c.t.eff.toFixed(2) + '</div>';
    return;
  }
  const maxE = c.isPred ? CFG.predSplitEnergy : c.isScav ? CFG.scavSplit : c.isDec ? CFG.decSplit : CFG.splitEnergy;
  const pct = Math.max(0, Math.min(100, (c.energy / maxE) * 100));
  title.innerHTML = '<span class="swatch" style="background:hsl(' + c.t.hue + ',85%,60%)"></span>' + kindLabel(c.kind);
  const a = ST.avg || {};
  const riverD = nearestRiverDist(c.x, c.z);
  const swell = t('panel.thirsty') + (isFinite(riverD) ? ' · ' + t('panel.riverAt', { d: Math.round(riverD) }) : ' · ' + t('panel.noRiver'));
  body.innerHTML =
    '<div class="ebar" title="' + t('panel.energy') + '"><i style="width:' + pct.toFixed(1) + '%"></i></div>' +
    '<div class="row"><span>' + t('panel.energy') + '</span><b>' + c.energy.toFixed(0) + ' / ' + maxE + '</b></div>' +
    (!c.isPred && !c.isDec && !c.isScav && Number.isFinite(c.stam)
      ? '<div class="row"><span>🏃 ' + t('panel.stamina') + '</span><b style="color:' +
        (c.stam < 0.35 ? '#e8a33a' : 'inherit') + '">' + Math.round(c.stam * 100) + '%</b></div>' : '') +
    '<div class="row"><span>' + t('panel.speed') + '</span><b>' + c.t.speed.toFixed(1) + '</b></div>' +
    '<div class="row"><span>' + t('panel.size') + '</span><b>' + c.t.size.toFixed(2) + '</b></div>' +
    '<div class="row"><span>' + t('panel.sense') + '</span><b>' + c.t.sense.toFixed(0) + '</b></div>' +
    '<div class="row"><span>' + t('panel.eff') + '</span><b>' + c.t.eff.toFixed(2) + '</b></div>' +
    (c.isPred
      ? '<div class="row"><span>🐺 ' + t('panel.agg') + '</span><b>' + (c.t.agg || 1).toFixed(2) + '</b></div>' +
        '<div class="row"><span>🗺 ' + t('panel.terr') + '</span><b>' + (c.t.terr || 1).toFixed(2) + '</b></div>'
      : (!c.isDec && !c.isScav
        ? '<div class="row"><span>🐇 ' + t('panel.tim') + '</span><b>' + (c.t.tim || 1).toFixed(2) + '</b></div>' +
          '<div class="row"><span>👥 ' + t('panel.herd') + '</span><b>' + (c.t.herd || 1).toFixed(2) + '</b></div>' : '')) +
    '<div class="row"><span>🛡 ' + t('panel.res') + '</span><b>' + (c.t.res || 0).toFixed(2) +
    ' <span style="color:#7faeaa">(×' + infectChanceFor(c.t.res).toFixed(3) + t('panel.resHint') + ')</span></b></div>' +
    (c.inf > 0 ? '<div class="row"><span>🦠 ' + t('panel.state') + '</span><b style="color:#8aff4a">' + t('panel.infected') + '</b></div>' : '') +
    (c.handle > 0 ? '<div class="row"><span>🍖 ' + t('panel.state') + '</span><b style="color:#e8a33a">' + t('panel.processing', { s: c.handle.toFixed(1) }) + '</b></div>' : '') +
    (c.t.maxAge > 0 ? '<div class="row"><span>⏳ ' + t('panel.age') + '</span><b style="color:' +
    (c.age >= 0.75 * c.t.maxAge ? '#e8a33a' : 'inherit') + '">' + c.age.toFixed(0) + 's / ' +
    c.t.maxAge.toFixed(0) + 's' + (c.age >= 0.75 * c.t.maxAge ? ' · ' + t('panel.senile') : '') + '</b></div>' : '') +
    (c.thirst > CFG.water.seekAt ? '<div class="row"><span>💧 ' + t('panel.thirst') + '</span><b style="color:#e8a33a">' + swell + '</b></div>' : '') +
    '<div class="note">' + t('panel.biomeMean', {
      preySpeed: (a.preySpeed || 0).toFixed(1), preyEff: (a.preyEff || 0).toFixed(2), predEff: (a.predEff || 0).toFixed(2),
    }) + '<br>' + t('panel.close') + '</div>';
}

/* ---------- pannello info ZONA (click su suolo/acqua): riusa #cellpanel ----------
   Stesso linguaggio visivo (righe .row/.note) e lo stesso nodo DOM: con la zona
   aperta panelCell è null, quindi il refresh live 250ms del pannello cellula non
   entra in conflitto. I dati arrivano da zoneInfo() (inspect.js, headless):
   nessuna round-trip al server - funziona in solo mode e nel single-file. */
let panelZone = null;
const TERRA_EMOJI = { sommersa: '🌊', spiaggia: '🏖️', piana: '🌿', collina: '⛰️', monte: '🏔️' };
const VEG_R = 40;   // raggio del conteggio vegetazione nella scheda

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
  panelCell = null;
  panelZone = info;
  renderZonePanel();
}
export function closeZonePanel() {
  panelZone = null;
  if (!panelCell) $('cellpanel').classList.remove('show');
}
export function isZonePanelOpen() { return !!panelZone; }
registerPanel('cell', () => { closeCellPanel(); closeZonePanel(); });

const TERR_KEY = { sommersa: 'zone.class.sommersa', spiaggia: 'zone.class.spiaggia', piana: 'zone.class.piana', collina: 'zone.class.collina', monte: 'zone.class.monte' };
const BIOME_KEY = { arido: 'zone.biome.arido', 'sub-umido': 'zone.biome.subumido', umido: 'zone.biome.umido' };
const FOOD_KEY = { assente: 'zone.foodLabel.assente', scarso: 'zone.foodLabel.scarso', moderato: 'zone.foodLabel.moderato', abbondante: 'zone.foodLabel.abbondante' };

function renderZonePanel() {
  const info = panelZone;
  if (!info) return;
  $('cellpanel').classList.add('show');
  const title = $('cellpanel-title'), body = $('cellpanel-body');
  const x = Math.round(info.x), z = Math.round(info.z);
  const cls = t(TERR_KEY[info.heightClass] || 'zone.class.piana');
  const riverTxt = info.riparian ? t('zone.riverRiparian')
    : isFinite(info.riverDist) ? t('zone.riverAt', { d: Math.round(info.riverDist) }) : t('zone.noRiver');
  const wxTxt = info.wxType ? wxName(info.wxType) : t('wx.clear');
  if (info.water) {
    title.innerHTML = '<span class="swatch" style="background:#3aa0c8"></span>🌊 ' + t('zone.water');
    body.innerHTML =
      '<div class="row"><span>' + t('zone.depth') + '</span><b>' + t('zone.depthVal', { d: info.depth.toFixed(1) }) + '</b></div>' +
      '<div class="row"><span>' + t('zone.river') + '</span><b>' + riverTxt + '</b></div>' +
      '<div class="row"><span>' + t('zone.coords') + '</span><b>x ' + x + ' · z ' + z + '</b></div>' +
      '<div class="note">' + t('zone.groundNote', { h: info.h.toFixed(1), w: WATER_Y.toFixed(1) }) + '<br>' + t('panel.close') + '</div>';
    return;
  }
  const trees = countNear(vegTrees, info.x, info.z, VEG_R);
  const rocks = countNear(vegRocks, info.x, info.z, VEG_R);
  const bushes = countNear(vegBushes, info.x, info.z, VEG_R);
  const grass = countNear(vegGrass, info.x, info.z, VEG_R);
  const flowers = countNear(vegFlowers, info.x, info.z, VEG_R);
  const reeds = countNear(vegReeds, info.x, info.z, VEG_R);
  const biomeTxt = BIOME_KEY[info.biome] ? t(BIOME_KEY[info.biome]) : info.biome;
  const foodTxt = FOOD_KEY[info.foodLabel] ? t(FOOD_KEY[info.foodLabel]) : info.foodLabel;
  const seasonTxt = info.season.replace(/^[^ ]+ /, '');
  const soilTxt = (info.rainMem || 0) > 0.25 ? t('zone.soilWet', { p: Math.round(info.rainMem * 100) })
    : (info.droughtMem || 0) > 0.25 ? t('zone.soilDry', { p: Math.round(info.droughtMem * 100) }) : t('zone.soilNormal');
  title.innerHTML = '<span class="swatch" style="background:#9dff6a"></span>' +
    (TERRA_EMOJI[info.heightClass] || '🌍') + ' ' + t('zone.zona', { cls });
  body.innerHTML =
    '<div class="row"><span>' + t('zone.quota') + '</span><b>' + info.h.toFixed(1) + ' · ' + cls + '</b></div>' +
    '<div class="row"><span>' + t('zone.biome') + '</span><b>' + biomeTxt + ' (' + info.moisture.toFixed(2) + ')</b></div>' +
    '<div class="row"><span>' + t('zone.river') + '</span><b>' + riverTxt + '</b></div>' +
    '<div class="row"><span>' + t('zone.food', { r: info.foodR }) + '</span><b>' + info.food + ' · ' + foodTxt + '</b></div>' +
    '<div class="row"><span>' + t('zone.foodGrowth') + '</span><b>×' + info.foodMul.toFixed(2) + '</b></div>' +
    '<div class="row"><span>' + t('zone.soil') + '</span><b>' + soilTxt + '</b></div>' +
    '<div class="row"><span>' + t('zone.vegetation', { r: VEG_R }) + '</span><b>🌲 ' + trees + ' · 🪨 ' + rocks + '</b></div>' +
    '<div class="row stack"><span>' + t('zone.undergrowth') + '</span><b>🌳 ' + bushes + ' · 🌾 ' + grass +
    ' · 🌷 ' + flowers + ' · 🎋 ' + reeds + '</b></div>' +
    '<div class="row"><span>' + t('zone.coords') + '</span><b>x ' + x + ' · z ' + z + '</b></div>' +
    '<div class="note">' + t('zone.foodNote', { season: tr(seasonTxt), seasonMul: info.seasonFoodMul.toFixed(2), wx: wxTxt, wxMul: info.wxFoodMul.toFixed(2) }) +
    '<br>' + t('panel.close') + '</div>';
}
onLangChange(() => { if (panelCell) renderCellPanel(); else if (panelZone) renderZonePanel(); });
