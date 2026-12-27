// Fork addition: keep same-origin static assets available across repeat visits and brief network loss.
const CACHE_PREFIX = 'tailfin-static-assets-';
const CACHE_NAME = CACHE_PREFIX + 'v13';
const MAX_ENTRIES = 500;

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(
      names
        .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
        .map((name) => caches.delete(name)),
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;

  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;

  // Vite's /assets tree contains the static aircraft, textures and other bundled resources.
  // Map tiles are handled separately by Tailfin's existing bounded TileDiskCache.
  const relativePath = url.pathname.slice(scope.pathname.length);
  if (!relativePath.startsWith('assets/')) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;

    const response = await fetch(request);
    if (!response.ok || response.type === 'opaque') return response;

    try {
      await cache.put(request, response.clone());
      const keys = await cache.keys();
      if (keys.length > MAX_ENTRIES) {
        const removeCount = keys.length - Math.floor(MAX_ENTRIES * 0.85);
        await Promise.all(keys.slice(0, removeCount).map((key) => cache.delete(key)));
      }
    } catch {
      // Quota/private-mode failures must never block the actual asset request.
    }
    return response;
  })());
});
