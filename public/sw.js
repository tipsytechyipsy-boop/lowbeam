// Keeps Lowbeam working when the car drives out of signal.
// Online: always the newest version. Offline: the last saved one.
const CACHE = 'lowbeam';
const FILES = ['./', 'style.css', 'app.js', 'audio.js', 'scenes.js', 'sign.js', 'qrcode.js', 'type.html', 'icon.svg', 'manifest.webmanifest', 'fonts/michroma.woff2', 'fonts/barlow-500.woff2'];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
