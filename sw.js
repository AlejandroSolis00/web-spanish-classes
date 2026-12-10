/* Service worker de la app (PWA): funciona sin conexión con lo ya visitado y muestra los avisos push.
   Al cambiar los archivos del sitio no hace falta tocar nada: las páginas, JS y CSS se piden primero a la red.
   Sube VERSION solo si cambia la lista PRECACHE. */
var VERSION = 'sc-v4';
var PRECACHE = [
  'index.html', 'agenda.html', 'panel.html', '404.html', 'ver.html',
  'lecciones-beginner1.html', 'lecciones-beginner2.html', 'lecciones-intermediate1.html', 'lecciones-advanced.html',
  'ejercicios-beginner1.html', 'ejercicios-beginner2.html', 'ejercicios-intermediate1.html', 'ejercicios-intermediate2.html', 'ejercicios-advanced1.html', 'ejercicios-advanced2.html',
  'site.css', 'agenda.css', 'panel.css', 'chrome.css', 'leccion.css', 'ejercicio.css',
  'catalog.js', 'site.js', 'store.js', 'login.js', 'agenda.js', 'panel.js', 'header.js', 'lesson-nav.js', 'ver.js', 'compartir.js', 'pwa.js',
  'manifest.webmanifest', 'assets/app/icon-192.png', 'assets/app/badge-96.png'
];
var SCOPE = self.registration.scope;
var abs = function (p) { return new URL(p, SCOPE).href; };

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) {
    // Uno a uno: si un archivo falla, los demás quedan guardados igual
    return Promise.all(PRECACHE.map(function (p) {
      return fetch(new Request(abs(p), { cache: 'reload' })).then(function (r) { if (r.ok) return c.put(abs(p), r); }).catch(function () {});
    }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// ---------- Red ----------
var CDN = /^https:\/\/(cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)\//;
function put(req, res) { if (res && (res.ok || res.type === 'opaque')) { var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); } return res; }
// Red primero; si tarda más de `wait` ms o no hay conexión, lo guardado
function networkFirst(req, wait, fallback) {
  return new Promise(function (resolve) {
    var done = false, finish = function (r) { if (!done && r) { done = true; resolve(r); } };
    var fromCache = function () { return caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then(function (r) { return r || (fallback ? caches.match(abs(fallback)) : null); }); };
    var t = setTimeout(function () { fromCache().then(finish); }, wait);
    fetch(req).then(function (r) { clearTimeout(t); put(req, r); finish(r); })
      .catch(function () { clearTimeout(t); fromCache().then(function (r) { finish(r || Response.error()); }); });
  });
}
function cacheFirst(req) { return caches.match(req).then(function (r) { return r || fetch(req).then(function (res) { return put(req, res); }); }); }

self.addEventListener('fetch', function (e) {
  var req = e.request; if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (CDN.test(req.url)) { e.respondWith(cacheFirst(req)); return; }   // versiones fijas y fuentes
  if (url.origin !== location.origin || url.href.indexOf(SCOPE) !== 0) return;  // Supabase y el resto: directo a la red
  if (/\.pdf$/i.test(url.pathname)) return;                                       // PDF: grandes, no se guardan
  if (/^assets\/(img|fonts|css|app)\//.test(url.href.slice(SCOPE.length))) { e.respondWith(cacheFirst(req)); return; }  // nombres con hash: no cambian
  e.respondWith(networkFirst(req, req.mode === 'navigate' ? 4000 : 6000, req.mode === 'navigate' ? 'index.html' : null));
});

// ---------- Avisos push ----------
self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  // Siempre se muestra una notificación: Safari (iOS) retira el permiso si un push llega sin mostrar nada
  e.waitUntil(self.registration.showNotification(d.title || 'Spanish Classes', {
    body: d.body || '', tag: d.tag || undefined, renotify: !!d.tag, lang: 'es',
    icon: abs('assets/app/icon-192.png'), badge: abs('assets/app/badge-96.png'),
    timestamp: d.ts || Date.now(), data: { url: d.url || 'agenda.html' }
  }));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var url = abs((e.notification.data && e.notification.data.url) || 'agenda.html');
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    var w = list.filter(function (c) { return c.url.indexOf(SCOPE) === 0; })[0];
    if (!w) return self.clients.openWindow(url);
    return w.focus().then(function (f) { f = f || w; return f.navigate ? f.navigate(url) : f.postMessage({ go: url }); })
      .catch(function () { return self.clients.openWindow(url); });
  }));
});
