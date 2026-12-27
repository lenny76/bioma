// PWA (issue #25): registra il service worker (public/sw.js) solo in produzione
// http/https, mai in dev Vite ne' da file://. Silenzioso in caso di errore.
// Espone anche isStandalone() e l'hook beforeinstallprompt (senza UI).

let installPrompt = null;
let hookWired = false;

export function isStandalone() {
  try {
    if (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches) return true;
    if (typeof navigator !== 'undefined' && navigator.standalone === true) return true;
  } catch {}
  return false;
}

export function getInstallPrompt() {
  return installPrompt;
}

export function initPWA() {
  // hook opzionale per un eventuale pulsante "Installa" futuro: nessuna UI qui
  try {
    if (typeof window !== 'undefined' && !hookWired) {
      hookWired = true;
      window.addEventListener('beforeinstallprompt', (e) => {
        try { e.preventDefault(); } catch {}
        installPrompt = e;
        window.__biomaInstallPrompt = e;
      });
      window.addEventListener('appinstalled', () => {
        installPrompt = null;
        try { delete window.__biomaInstallPrompt; } catch {}
      });
    }
  } catch {}

  try {
    if (typeof location === 'undefined') return false;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return false;
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
    // ?nosw disattiva esplicitamente il service worker (debug)
    try {
      if (new URLSearchParams(location.search).has('nosw')) return false;
    } catch {}
    // Vite dev: niente SW per non servire index/asset stale durante lo sviluppo
    let isDev = false;
    try { isDev = !!(import.meta.env && import.meta.env.DEV); } catch {}
    if (isDev) return false;

    const swUrl = new URL('./sw.js', document.baseURI);
    const scope = new URL('./', document.baseURI);
    const reg = navigator.serviceWorker.register(swUrl, { scope });
    if (reg && typeof reg.catch === 'function') reg.catch(() => {});
    return true;
  } catch {
    return false;
  }
}
