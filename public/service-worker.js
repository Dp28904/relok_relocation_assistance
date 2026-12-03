// Minimal service worker. It does ONE thing: when a page navigation fails because
// the device is offline, show /offline instead of the browser's error page.
// It never caches app pages, API responses or anything signed-in, so nobody can
// ever be shown stale or someone else's data.
const CACHE = 'relok-offline-v2';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add('/offline')).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => caches.match('/offline')));
});
