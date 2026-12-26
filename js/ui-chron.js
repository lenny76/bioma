// Pannello cronaca del bioma (📜 / tasto C): record cumulativi + registro eventi
// (ultimo sopra). Toast separati per gli eventi major (fuoco, epidemia,
// estinzione): il toast di feedback (#toast) è a vocazione singola, qui la pila serve.
import { DAY_LEN } from './config.js';
import { $ } from './dom.js';
import { ST } from './state.js';
import { chronAll, chronVersion, chronArrived } from './chronicle.js';
import { registerPanel, closeOtherPanels } from './ui-panel-sync.js';

let chronOpen = false;
let chronSeenVer = -1;     // ridisegno la lista solo quando l'anello cambia
let chronLastId = 0;       // ultima voce "vista": i toast sono solo per le più nuove
let chronInit = false;     // primo payload di rete = storia, nessun toast

export function isChronOpen() { return chronOpen; }
export function toggleChron() {
  chronOpen = !chronOpen;
  if (chronOpen) closeOtherPanels('chron');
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
registerPanel('chron', closeChron);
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
