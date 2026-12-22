const CACHE_NAME = 'kisora-static-v2';
const PRECACHE = [
  '/',
  '/index.html',
  '/style.css?v=20261222-1',
  '/app.js?v=20261222-1',
  '/install.js?v=20261222-1',
  '/config.js?v=20261222-1',
  '/manifest.webmanifest',
  '/cgu.html',
  '/logo.png',
  '/icon-192.png',
  '/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.allSettled(PRECACHE.map(async (url) => {
      try {
        const response = await fetch(url, { cache: 'reload' });
        if (response.ok) await cache.put(url, response);
      } catch {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith('kisora-static-') && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname === '/sw.js') return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          if (url.pathname === '/' || url.pathname === '/index.html') {
            await cache.put('/index.html', response.clone());
          } else if (url.pathname === '/cgu.html') {
            await cache.put('/cgu.html', response.clone());
          }
        }
        return response;
      } catch {
        return await caches.match(request)
          || await caches.match(url.pathname)
          || await caches.match('/index.html')
          || new Response('KISORA\nPas de connexion Internet. Réessayez dès qu’elle revient.', {
            headers: { 'content-type': 'text/plain; charset=utf-8' },
          });
      }
    })());
    return;
  }

  const staticAsset = /\.(?:js|css|png|webp|jpg|jpeg|svg|ico|woff2|webmanifest)$/.test(url.pathname);
  if (!staticAsset) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;

    try {
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
      return response;
    } catch {
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
});