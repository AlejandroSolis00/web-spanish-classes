/* App instalable (PWA): registra sw.js y gestiona los avisos push de este dispositivo.
   En iPhone/iPad (iOS 16.4 o posterior) los avisos solo funcionan con la app añadida a la pantalla de inicio.
   La clave pública VAPID va aquí; la privada solo en los secretos de la función «avisos» de Supabase. */
(function () {
  var VAPID = 'BFWKPE4zvgZVzfnJC0ILT4ZH4jkEwXOjZE3Mfly_08n-Jm4U7iLegwIycNNdkBEO91zoGx1KxzPI_OrMLvvWzn0';
  var SAVED = 'sc.push.saved';   // endpoint|fecha del último registro en la nube
  var ua = navigator.userAgent;
  var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var standalone = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  var hasSW = 'serviceWorker' in navigator && window.isSecureContext;
  var canPush = hasSW && 'PushManager' in window && 'Notification' in window;

  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} return null; }
  var ready = hasSW ? navigator.serviceWorker.register('sw.js', { scope: './' }).then(function () { return navigator.serviceWorker.ready; }) : Promise.reject(new Error('sin service worker'));
  ready.catch(function () {});
  if (hasSW) navigator.serviceWorker.addEventListener('message', function (e) { if (e.data && e.data.go) location.href = e.data.go; });

  function key() {
    var s = VAPID.replace(/-/g, '+').replace(/_/g, '/'), raw = atob(s + '==='.slice((s.length + 3) % 4)), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function sameKey(sub) {
    var k = sub.options && sub.options.applicationServerKey; if (!k) return true;
    var a = new Uint8Array(k), b = key(); if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  function current() { return ready.then(function (r) { return r.pushManager.getSubscription(); }); }
  function subscribe(r) { return r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key() }); }
  function store(sub) { return SC.push.save(sub).then(function () { ls(SAVED, sub.endpoint + '|' + Date.now()); return sub; }); }

  // 'ios-install' | 'unsupported' | 'denied' | 'off' | 'on'
  function state() {
    if (isIOS && !standalone) return Promise.resolve('ios-install');
    if (!canPush) return Promise.resolve('unsupported');
    if (Notification.permission === 'denied') return Promise.resolve('denied');
    return current().then(function (s) { return s && Notification.permission === 'granted' ? 'on' : 'off'; }, function () { return 'unsupported'; });
  }
  // Llamar directamente desde un toque/clic: Safari solo pide permiso con un gesto del usuario
  function enable() {
    if (!canPush) return Promise.reject(new Error('unsupported'));
    var perm = Notification.permission === 'granted' ? Promise.resolve('granted') : new Promise(function (ok) { var r = Notification.requestPermission(ok); if (r && r.then) r.then(ok); });
    return perm.then(function (p) {
      if (p !== 'granted') throw new Error(p === 'denied' ? 'denied' : 'dismissed');
      return ready;
    }).then(function (r) {
      return r.pushManager.getSubscription().then(function (s) {
        if (s && sameKey(s)) return s;
        return (s ? s.unsubscribe() : Promise.resolve()).then(function () { return subscribe(r); });
      });
    }).then(store);
  }
  function disable() {
    return current().then(function (s) {
      ls(SAVED, null); if (!s) return;
      return SC.push.remove(s.endpoint).catch(function () {}).then(function () { return s.unsubscribe(); });
    });
  }
  // Al abrir: confirma en la nube la suscripción de este dispositivo (iOS puede renovarla o perderla)
  function refresh() {
    if (!canPush || Notification.permission !== 'granted' || !window.SC || !SC.hasSession()) return;
    ready.then(function (r) {
      return r.pushManager.getSubscription().then(function (s) {
        if (s && sameKey(s)) return s;
        return (s ? s.unsubscribe() : Promise.resolve()).then(function () { return subscribe(r); });
      });
    }).then(function (s) {
      var prev = (ls(SAVED) || '').split('|');
      if (prev[0] !== s.endpoint || Date.now() - (+prev[1] || 0) > 12 * 3600e3) return store(s);
    }).catch(function () {});
  }
  if (document.readyState === 'complete') setTimeout(refresh, 1500); else window.addEventListener('load', function () { setTimeout(refresh, 1500); });

  window.SC_PWA = { isIOS: isIOS, standalone: standalone, canPush: canPush, state: state, enable: enable, disable: disable, test: function () { return SC.push.test(); } };
})();
