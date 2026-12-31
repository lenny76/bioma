// Accessibilita' (issue #46, browser-only): prefers-reduced-motion e gestione
// del focus nelle modali (dialog + trap Tab + ripristino del focus all'uscita).
const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), ' +
  'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function prefersReducedMotion() {
  try {
    return typeof matchMedia === 'function' && matchMedia(REDUCED_QUERY).matches;
  } catch { return false; }
}

export function onReducedMotionChange(fn) {
  try {
    const mq = matchMedia(REDUCED_QUERY);
    const h = e => fn(!!e.matches);
    if (mq.addEventListener) mq.addEventListener('change', h);
    else if (mq.addListener) mq.addListener(h);
  } catch { /* matchMedia non disponibile */ }
}

function focusables(root) {
  if (!root) return [];
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter(el => {
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
    try {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      return el.getClientRects().length > 0;
    } catch { return false; }
  });
}

const prevFocus = new WeakMap();

/* Ricorda chi aveva il focus prima di aprire la modale. */
export function rememberFocus(modal) {
  if (modal && typeof document !== 'undefined') prevFocus.set(modal, document.activeElement);
}

/* Porta il focus dentro la modale: preferisce la tab attiva, poi il primo
   controllo focusabile (altrimenti la modale stessa con tabindex=-1). */
export function focusModal(modal) {
  if (!modal) return;
  const list = focusables(modal);
  const target = list.find(el => el.classList.contains('active')) || list[0] || modal;
  if (target === modal && !modal.hasAttribute('tabindex')) modal.setAttribute('tabindex', '-1');
  try { target.focus({ preventScroll: true }); }
  catch { try { target.focus(); } catch { /* best effort */ } }
}

/* Ripristina il focus su chi aveva aperto la modale (se ancora nel DOM). */
export function restoreFocus(modal) {
  if (!modal) return;
  const el = prevFocus.get(modal);
  prevFocus.delete(modal);
  if (el && el.isConnected && typeof el.focus === 'function') {
    try { el.focus({ preventScroll: true }); return; } catch { /* fallback sotto */ }
  }
  const ae = typeof document !== 'undefined' ? document.activeElement : null;
  if (ae && modal.contains(ae) && typeof ae.blur === 'function') ae.blur();
}

/* Cicla il Tab dentro la modale (primo/ultimo elemento). */
export function trapTab(modal, e) {
  if (!modal || e.key !== 'Tab') return false;
  const list = focusables(modal);
  if (!list.length) { e.preventDefault(); return true; }
  const first = list[0], last = list[list.length - 1];
  const ae = document.activeElement;
  if (e.shiftKey) {
    if (ae === first || !modal.contains(ae)) { e.preventDefault(); last.focus(); }
  } else if (ae === last || !modal.contains(ae)) {
    e.preventDefault(); first.focus();
  }
  return true;
}

function activeModal() {
  if (typeof document === 'undefined') return null;
  const ov = document.getElementById('overlay');
  if (ov && ov.classList.contains('show')) return ov;
  const sf = document.getElementById('sfida');
  if (sf && sf.classList.contains('show')) return sf;
  return null;
}

let inited = false;
export function initA11y() {
  if (inited || typeof window === 'undefined') return;
  inited = true;
  // capture: intercetta Tab prima che il browser esca dalla modale
  window.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const m = activeModal();
    if (m) trapTab(m, e);
  }, true);
}
