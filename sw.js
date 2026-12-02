/* Freight Hub phone app service worker (v4.21). Keeps only the app's own files, so it opens fast.
   Never stores load data: the Hub API (a POST to script.google.com) always goes to the network. */
const CACHE = 'fh-phone-4.21';
const FILES = ['./', 'index.html', 'app.css', 'app.js', 'config.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).catch(() => {})); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('fh-phone-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;   // the Hub API and everything else: network only
  // the app's files: show the saved copy now, fetch a fresh one for next time (config.js and index always checked)
  e.respondWith(caches.open(CACHE).then(c => c.match(req, { ignoreSearch: true }).then(hit => {
    const net = fetch(req).then(r => { if (r && r.ok) c.put(req, r.clone()); return r; }).catch(() => hit);
    return /config\.js$|\/$|index\.html$/.test(url.pathname) ? net.then(r => r || hit) : (hit || net);
  })));
});
