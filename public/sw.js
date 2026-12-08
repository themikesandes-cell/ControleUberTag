// Service worker do Controle de Visitas & Uber.
// Estratégia: sempre tenta a rede primeiro (pra pegar atualizações na hora);
// se estiver sem internet, usa a última versão salva. Chamadas de /api nunca vão pro cache.
var CACHE = 'cv-uber-v1';
var PRECACHE = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(PRECACHE); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/api/') === 0) return;

  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req.mode === 'navigate' ? '/' : req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req.mode === 'navigate' ? '/' : req).then(function (r) { return r || caches.match('/'); });
    })
  );
});
