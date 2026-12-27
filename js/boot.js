// Caricamento progressivo (issue #26): splash di avvio (#boot) e rinvio del
// lavoro pesante non critico a quando il browser e' in idle. Browser-only.

const BOOT_TRANSITION_MS = 500;

/* Nasconde e rimuove l'overlay #boot quando la scena e' pronta e sono stati
   renderizzati almeno 2 frame. Difensivo se #boot manca. Ritorna una Promise
   risolta quando l'elemento e' stato rimosso (o subito se non c'e'). */
export function initBootSplash() {
  if (typeof document === 'undefined') return Promise.resolve(false);
  const el = document.getElementById('boot');
  if (!el) return Promise.resolve(false);
  if (el.__biomaBoot) return el.__biomaBoot;

  const promise = new Promise((resolve) => {
    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    let frames = 0;
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      // prima boot-hide (dissolvenza CSS ~450ms), poi boot-done + rimozione
      try { el.classList.add('boot-hide'); } catch {}
      let removed = false;
      const cleanup = () => {
        if (removed) return;
        removed = true;
        try { el.removeEventListener('transitionend', cleanup); } catch {}
        try { el.classList.add('boot-done'); } catch {}
        try { if (el.parentNode) el.parentNode.removeChild(el); else if (el.remove) el.remove(); } catch {}
        resolve(true);
      };
      try { el.addEventListener('transitionend', cleanup, { once: true }); } catch {}
      // fallback se la transizione CSS non scatta (reduced-motion / display:none)
      setTimeout(cleanup, BOOT_TRANSITION_MS + 80);
    };

    const tick = () => {
      if (finished) return;
      frames++;
      const elapsed = now() - t0;
      const hasBioma = typeof window !== 'undefined' && !!window.__bioma;
      // almeno 2 frame renderizzati; se __bioma non compare (dev parziale)
      // sblocca comunque dopo ~1.5s, con hard-cap a 5s.
      if (frames >= 2 && (hasBioma || elapsed >= 1500)) { finish(); return; }
      if (elapsed >= 5000) { finish(); return; }
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(tick);
      else setTimeout(tick, 16);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(tick);
    else setTimeout(tick, 16);
  });
  try { el.__biomaBoot = promise; } catch {}
  return promise;
}

/* Esegue fn() quando il browser e' in idle (requestIdleCallback con timeout 800)
   oppure, in fallback, al primo rAF/setTimeout dopo delayMs. Gli errori di fn
   vengono inghiottiti per non sporcare la console. Ritorna una funzione cancel(). */
export function deferHeavy(fn, delayMs = 0) {
  if (typeof fn !== 'function') return () => {};
  let cancelled = false;
  let idleId = null;
  let timerId = null;
  let rafId = null;

  const run = () => {
    if (cancelled) return;
    try { fn(); } catch { /* lavoro differito non critico: non propagare */ }
  };

  const schedule = () => {
    if (cancelled) return;
    if (typeof requestIdleCallback === 'function') {
      try {
        idleId = requestIdleCallback(() => { idleId = null; run(); }, { timeout: 800 });
        return;
      } catch { /* fallback sotto */ }
    }
    if (typeof requestAnimationFrame === 'function') {
      try {
        rafId = requestAnimationFrame(() => { rafId = null; run(); });
        return;
      } catch { /* fallback sotto */ }
    }
    timerId = setTimeout(() => { timerId = null; run(); }, 0);
  };

  const delay = Number(delayMs) > 0 ? Number(delayMs) : 0;
  if (delay > 0) {
    timerId = setTimeout(() => { timerId = null; schedule(); }, delay);
  } else {
    schedule();
  }

  return function cancel() {
    cancelled = true;
    try { if (idleId != null && typeof cancelIdleCallback === 'function') cancelIdleCallback(idleId); } catch {}
    try { if (timerId != null) clearTimeout(timerId); } catch {}
    try { if (rafId != null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId); } catch {}
    idleId = null; timerId = null; rafId = null;
  };
}
