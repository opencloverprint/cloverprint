// Offline support: keep the app's own files cached. Never touches requests to
// other servers (timestamp calendars, block explorers): those always go live.
const CACHE = 'cloverprint-v4';
const SHELL = [
  './', 'app/', 'app/index.html', 'app/app.css', 'app/main.js',
  'verify/', 'verify/index.html', 'verify/verify.css', 'verify/main.js',
  'lib/ots.js', 'lib/sha256.js', 'lib/ripemd160.js', 'lib/vault.js', 'lib/snapshot.js', 'lib/ignore.js',
  'lib/check.js', 'lib/lookalike.js', 'lib/preview.js', 'lib/card.js', 'lib/dom.js', 'lib/i18n.js', 'lib/i18n-es.js',
  'icon.svg', 'manifest.webmanifest', 'brand/logo-mark.svg',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Network first, so updates arrive; the cache answers when offline.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request)
    .then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
