// Pannello cronaca del bioma (📜 / tasto C): record cumulativi + registro eventi
// (ultimo sopra). Toast separati per gli eventi major (fuoco, epidemia,
// estinzione): il toast di feedback (#toast) è a vocazione singola, qui la pila serve.
import { DAY_LEN } from './config.js';
import { $ } from './dom.js';
import { ST } from './state.js';
import { chronAll, chronVersion, chronArrived } from './chronicle.js';
import { registerPanel, closeOtherPanels } from './ui-panel-sync.js';
import { focusEvent } from './ui-events.js';
import { t as tt, translateChronicle, onLangChange } from './i18n.js';

let chronOpen = false;
let chronSeenVer = -1;     // ridisegno la lista solo quando l'anello cambia
let chronLastId = 0;       // ultima voce "vista": i toast sono solo per le più nuove
let chronInit = false;     // primo payload di rete = storia, nessun toast
let chronJumpsWired = false; // delega click/tastiera su #chron-list (una volta sola)

export function isChronOpen() { return chronOpen; }
export function toggleChron() {
  chronOpen = !chronOpen;
  if (chronOpen) closeOtherPanels('chron');
  $('chronpanel').classList.toggle('show', chronOpen);
  $('btn-chron').classList.toggle('active', chronOpen);
  $('btn-chron').setAttribute('aria-expanded', String(chronOpen));
  if (chronOpen) { chronSeenVer = -1; updateChron(); }
}
export function closeChron() {
  if (!chronOpen) return;
  chronOpen = false;
  $('chronpanel').classList.remove('show');
  $('btn-chron').classList.remove('active');
  $('btn-chron').setAttribute('aria-expanded', 'false');
}
registerPanel('chron', closeChron);
/* timestamp di gioco: giorno + orologio (stesso offset del clock HUD) */
function chronStamp(t) {
  const day = Math.floor(t / DAY_LEN) + 1;
  const hh = (((t / DAY_LEN) % 1) * 24 + 6) % 24;
  return tt('chronStamp.day', { d: day }) + ' ' + String(Math.floor(hh)).padStart(2, '0') + ':' + String(Math.floor((hh % 1) * 60)).padStart(2, '0');
}
function chronToast(e) {
  const box = $('chrontoasts');
  const d = document.createElement('div');
  d.className = 'ct';
  d.textContent = e.icon + ' ' + translateChronicle(e.text);
  box.appendChild(d);
  while (box.children.length > 3) box.firstChild.remove();
  requestAnimationFrame(() => d.classList.add('show'));
  setTimeout(() => { d.classList.remove('show'); setTimeout(() => d.remove(), 300); }, 4200);
}
/* le voci con coordinate finiti (.ce-jump) portano la camera sulla zona */
function wireChronJumps() {
  if (chronJumpsWired) return;
  const list = $('chron-list');
  if (!list) return;
  chronJumpsWired = true;
  const jump = el => {
    if (!el || !list.contains(el)) return;
    const x = parseFloat(el.dataset.x), z = parseFloat(el.dataset.z);
    if (Number.isFinite(x) && Number.isFinite(z)) focusEvent(x, z);
  };
  list.addEventListener('click', e => {
    const el = e.target && e.target.closest ? e.target.closest('.ce-jump') : null;
    if (!el || !list.contains(el)) return;
    e.preventDefault();
    jump(el);
  });
  list.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
    const el = e.target && e.target.closest ? e.target.closest('.ce-jump') : null;
    if (!el || !list.contains(el)) return;
    e.preventDefault();
    jump(el);
  });
}
export function updateChron() {
  const ring = chronAll();
  // toast: primo payload di rete adottato in silenzio (storia); in solo il
  // registro parte vuoto e ogni voce major successiva sale a toast
  if (!chronInit && chronArrived()) { chronInit = true; chronLastId = ring.length ? ring[ring.length - 1].id : 0; }
  for (const e of ring) if (e.id > chronLastId) { chronLastId = e.id; if (e.major) chronToast(e); }
  if (!chronOpen) return;
  wireChronJumps();
  const v = chronVersion();
  if (v === chronSeenVer) return;
  chronSeenVer = v;
  $('chron-records').textContent = tt('chron.records', {
    storms: ST.storms, fires: ST.fires, gen: ST.generation, mut: ST.mutations,
  });
  let html = '';
  for (let i = ring.length - 1; i >= 0; i--) {
    const e = ring[i];
    const jump = Number.isFinite(e.x) && Number.isFinite(e.z);
    const cls = 'ce' + (e.major ? ' major' : '') + (jump ? ' ce-jump' : '');
    const attrs = jump
      ? ' role="button" tabindex="0" data-x="' + e.x + '" data-z="' + e.z + '" title="' + tt('chron.goto') + '"'
      : '';
    const go = jump ? '<span class="ce-go" aria-hidden="true">➜</span>' : '';
    html += '<div class="' + cls + '"' + attrs + '><b>' + chronStamp(e.t) + '</b><span>' + e.icon + ' ' + translateChronicle(e.text) + '</span>' + go + '</div>';
  }
  $('chron-list').innerHTML = html || '<div class="ce"><b>—</b><span>' + tt('chron.empty') + '</span></div>';
}
onLangChange(() => {
  chronSeenVer = -1;
  updateChron();
});
