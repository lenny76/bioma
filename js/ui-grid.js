// Modalità griglia d'ispezione (issue #5, estensione opzionale): toggle
// pulsante/tasto G che cicla off → umidità → quota → cibo → off. La mesh vive
// in gridinspect.js; qui la legenda (#gridlegend) con la scala colori attiva.
import { $ } from './dom.js';
import { GRID_LABELS, GRID_QUOTA_COLORS, gridColorMoisture, gridColorFood } from './inspect.js';
import { gridCycle } from './gridinspect.js';
import { toast } from './ui-toast.js';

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
