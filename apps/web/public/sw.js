/**
 * Service Worker Antigravedad — Caché Offline Selectivo On-Demand.
 *
 * Reglas:
 * - Nunca precachea todas las panorámicas al instalar (evita saturar 4G).
 * - Nunca intercepta /api/ (SSE streaming y analítica en vivo siempre van a red).
 * - Guarda bajo demanda hasta 28 imágenes WebP visitadas para permitir navegación
 *   fluida si cae el Wi-Fi durante la demostración.
 */
const CACHE_NAME = 'visor-bolsillo-assets-v1';
const MAX_CACHED_ASSETS = 28;

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

async function trimCache(cache) {
  const keys = await cache.keys();
  if (keys.length <= MAX_CACHED_ASSETS) return;
  const excess = keys.length - MAX_CACHED_ASSETS;
  for (let i = 0; i < excess; i++) {
    await cache.delete(keys[i]);
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/health')) return;

  // Cache-First on-demand únicamente para activos WebP estáticos
  if (url.pathname.startsWith('/assets/') && url.pathname.endsWith('.webp')) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;

        const networkRes = await fetch(req);
        if (networkRes.ok) {
          await cache.put(req, networkRes.clone());
          await trimCache(cache);
        }
        return networkRes;
      })
    );
    return;
  }

  // Network-First con fallback a caché para el shell HTML/JS/CSS
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(async (res) => {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(req, res.clone());
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (await cache.match(req)) || Response.error();
        })
    );
  }
});
