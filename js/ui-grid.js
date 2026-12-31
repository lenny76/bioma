// Modalità griglia d'ispezione (issue #5, estensione opzionale): toggle
// pulsante/tasto G che cicla off → umidità → quota → cibo → off. La mesh vive
// in gridinspect.js; qui la legenda (#gridlegend) con la scala colori attiva.
import { $ } from './dom.js';
import { GRID_QUOTA_COLORS, gridColorMoisture, gridColorFood } from './inspect.js';
import { gridCycle } from './gridinspect.js';
import { toast } from './ui-toast.js';
import { t, onLangChange } from './i18n.js';

const hexCss = c => '#' + c.toString(16).padStart(6, '0');
const gridLegendRow = (c, label) =>
  '<div><span class="dot" style="background:' + hexCss(c) + ';color:' + hexCss(c) + '"></span>' + label + '</div>';
let lastMode = null;

function renderGridLegend(m) {
  let html = '<div class="gl-title">' + t('grid.' + m) + ' <span class="gl-key">' + t('grid.key') + '</span></div>';
  if (m === 'umidita') {
    html += gridLegendRow(gridColorMoisture(0), t('grid.val.arido')) +
      gridLegendRow(gridColorMoisture(0.5), t('grid.val.subumido')) +
      gridLegendRow(gridColorMoisture(1), t('grid.val.umido'));
  } else if (m === 'quota') {
    for (const k of ['sommersa', 'spiaggia', 'piana', 'collina', 'monte']) {
      html += gridLegendRow(GRID_QUOTA_COLORS[k], t('zone.class.' + k));
    }
  } else {
    html += gridLegendRow(gridColorFood(0), t('grid.val.assente')) +
      gridLegendRow(gridColorFood(1), t('grid.val.scarso')) +
      gridLegendRow(gridColorFood(5), t('grid.val.moderato')) +
      gridLegendRow(gridColorFood(9), t('grid.val.abbondante'));
  }
  $('gridlegend').innerHTML = html;
}

export function cycleGrid() {
  const m = gridCycle();
  const btn = $('btn-grid');
  lastMode = m;
  if (m === null) {
    btn.textContent = '🗺 ' + t('grid.btn');
    btn.classList.remove('active');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-pressed', 'false');
    $('gridlegend').classList.remove('show');
    toast('🗺 ' + t('toast.gridOff'));
    return;
  }
  btn.textContent = '🗺 ' + t('grid.' + m);
  btn.classList.add('active');
  btn.setAttribute('aria-expanded', 'true');
  btn.setAttribute('aria-pressed', 'true');
  renderGridLegend(m);
  $('gridlegend').classList.add('show');
  toast('🗺 ' + t('toast.gridMode', { mode: t('grid.' + m) }));
}
onLangChange(() => {
  if (lastMode !== null) {
    $('btn-grid').textContent = '🗺 ' + t('grid.' + lastMode);
    renderGridLegend(lastMode);
  } else {
    $('btn-grid').textContent = '🗺 ' + t('grid.btn');
  }
});
