// Modalità foto (browser-only): nasconde HUD, pannelli, toast, marker e
// comandi; la camera resta libera (orbit/zoom/pan) e la simulazione continua.
// Pulsante dedicato + tasto P, uscita con P/ESC o pulsante. Scatto PNG dal
// canvas corrente (render sincrono + toDataURL, nessun effetto sul modello).
import { renderer, composer } from './scene.js';
import { $ } from './dom.js';
import { toast } from './ui-toast.js';
import { stopFollow } from './ui-minimap.js';
import { t, onLangChange } from './i18n.js';

let active = false;
let wired = false;

export function isPhotoMode() { return active; }

function syncUI() {
  document.body.classList.toggle('photo-mode', active);
  const btn = $('btn-photo');
  if (btn) {
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.textContent = t(active ? 'photo.btnExit' : 'photo.btn');
    btn.title = t('photo.title');
    btn.setAttribute('aria-label', t('photo.aria'));
  }
  const bar = $('photo-actions');
  if (bar) bar.setAttribute('aria-hidden', active ? 'false' : 'true');
  const shot = $('photo-shot');
  if (shot) shot.disabled = !active;
}

export function togglePhoto(force) {
  const next = typeof force === 'boolean' ? force : !active;
  if (next === active) return active;
  active = next;
  if (active) {
    // camera libera: interrompe l'eventuale follow di una cellula
    try { stopFollow(); } catch { /* modulo minimappa non pronto */ }
  }
  syncUI();
  return active;
}

export function capturePhoto() {
  if (!active) return false;
  try {
    // render fresco nello stesso task: il canvas è serializzabile anche senza
    // preserveDrawingBuffer
    composer.render();
    const url = renderer.domElement.toDataURL('image/png');
    if (!url || url.length < 32) throw new Error('canvas vuoto');
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bioma-3d-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    const flash = $('photo-flash');
    if (flash) {
      flash.classList.remove('go');
      void flash.offsetWidth; // riavvia l'animazione del lampo
      flash.classList.add('go');
    }
    return true;
  } catch (err) {
    try { toast('⚠ ' + t('toast.photoFail')); } catch { /* ignore */ }
    return false;
  }
}

export function initPhoto() {
  if (wired) return;
  wired = true;
  onLangChange(() => syncUI());
  syncUI();
  const btn = $('btn-photo');
  if (btn) btn.onclick = () => togglePhoto();
  const exit = $('photo-exit');
  if (exit) exit.onclick = () => togglePhoto(false);
  const shot = $('photo-shot');
  if (shot) shot.onclick = () => capturePhoto();
  // pulsante discreto di uscita: se manca nel DOM lo creiamo
  if (!$('photo-actions') && document.body) {
    const bar = document.createElement('div');
    bar.id = 'photo-actions';
    bar.setAttribute('aria-hidden', 'true');
    const b1 = document.createElement('button');
    b1.id = 'photo-shot'; b1.type = 'button'; b1.textContent = t('photo.shot'); b1.title = t('photo.shotTitle');
    const b2 = document.createElement('button');
    b2.id = 'photo-exit'; b2.type = 'button'; b2.textContent = t('photo.exit'); b2.title = t('photo.exitTitle');
    bar.appendChild(b1); bar.appendChild(b2);
    document.body.appendChild(bar);
    b1.onclick = () => capturePhoto();
    b2.onclick = () => togglePhoto(false);
  }
}
