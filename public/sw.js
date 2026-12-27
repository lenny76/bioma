// Service worker Bioma 3D (issue #25): cache offline.
// - navigation: network-first con fallback all'index in cache (mai stale in dev:
//   il SW non viene registrato in dev, e in produzione l'HTML resta fresco online)
// - asset: stale-while-revalidate (risposta cache immediata + refresh in background)
// Ignora metodi non GET, origini diverse, /ws e richieste Range.
const CACHE = 'bioma3d-v1';
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-192-maskable.png',
  './icons/icon-512-maskable.png',
];

// Asset con hash citati da index.html (JS/CSS del bundle Vite, vendor locale):
// senza precache il primo avvio offline non li troverebbe, perche' il SW
// controlla la pagina solo dopo la registrazione.
function discoverAssets(html) {
  const out = new Set();
  try {
    const re = /(?:src|href)=["']([^"']+)["']/g;
    let m;
    while ((m = re.exec(html))) {
      const p = m[1];
      if (!/(?:^|\/)(?:assets|vendor)\/[^"']+\.(?:m?js|css|png|svg|webp|woff2?)/i.test(p)) continue;
      try {
        const u = new URL(p, self.registration.scope);
        if (u.origin === self.location.origin) out.add(u.href);
      } catch {}
    }
  } catch {}
  return [...out];
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE);
      const urls = [...PRECACHE];
      try {
        const res = await fetch('./index.html', { cache: 'reload' });
        if (res && res.ok) {
          const html = await res.text();
          for (const u of discoverAssets(html)) urls.push(u);
        }
      } catch {}
      try {
        await cache.addAll(urls);
      } catch {
        // un asset mancante non deve impedire l'installazione: prova i singoli
        for (const url of urls) {
          try { await cache.add(new Request(url, { cache: 'reload' })); } catch {}
        }
      }
    } catch {}
    try { await self.skipWaiting(); } catch {}
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    } catch {}
    try { await self.clients.claim(); } catch {}
  })());
});

function isSameOriginHttp(url) {
  return url.origin === self.location.origin && (url.protocol === 'http:' || url.protocol === 'https:');
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!req || req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (!isSameOriginHttp(url)) return;
  if (url.pathname === '/ws' || url.pathname.startsWith('/ws/')) return;
  if (url.pathname.endsWith('/ws') || url.pathname.endsWith('/ws/')) return;
  try { if (req.headers.has('range')) return; } catch {}

  // navigation: network-first, fallback cache index.html
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res && res.ok) {
          try {
            const cache = await caches.open(CACHE);
            cache.put('./index.html', res.clone()).catch(() => {});
          } catch {}
        }
        return res;
      } catch {
        try {
          const cache = await caches.open(CACHE);
          const cached = (await cache.match('./index.html')) || (await cache.match('./'));
          if (cached) return cached;
        } catch {}
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      }
    })());
    return;
  }

  // asset: stale-while-revalidate / cache-first
  event.respondWith((async () => {
    let cache = null;
    let cached = null;
    try {
      cache = await caches.open(CACHE);
      cached = await cache.match(req);
    } catch {}
    const network = fetch(req).then((res) => {
      if (res && res.status === 200 && res.type !== 'opaque' && res.type !== 'error' && cache) {
        try { cache.put(req, res.clone()).catch(() => {}); } catch {}
      }
      return res;
    }).catch(() => null);
    if (cached) {
      try { event.waitUntil(network.catch(() => null)); } catch {}
      return cached;
    }
    const res = await network;
    if (res) return res;
    return new Response('', { status: 504, statusText: 'Offline' });
  })());
});
