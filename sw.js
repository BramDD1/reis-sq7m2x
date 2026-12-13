/* Service worker: bewaart enkel de app-bestanden zodat de app snel en offline opent.
 * Je reisgegevens staan NIET hier maar in de opslag van je toestel. */
var CACHE = 'reisplanner-v6';
var FILES = [
  './', 'index.html', 'style.css', 'app.js', 'theme.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/icon-maskable-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// Eerst het netwerk proberen (zo krijg je updates), anders de bewaarde versie.
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // externe links nooit onderscheppen
  e.respondWith(
    // no-cache: altijd bij de server nagaan of er een nieuwere versie is (anders tot 10 min oude kopie).
    fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' })).then(function (res) {
      if (res && res.ok && res.type === 'basic') {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req.url.split('?')[0], copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req.url.split('?')[0], { ignoreSearch: true }).then(function (r) {
        return r || (req.mode === 'navigate' ? caches.match('index.html') : undefined);
      });
    })
  );
});
