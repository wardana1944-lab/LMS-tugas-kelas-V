/* sw.js — membuat aplikasi terbuka cepat dan tetap tampil saat sinyal buruk.
   Data (database) TIDAK disimpan di sini; hanya tampilan aplikasi. */
const C = 'rb-v2';
const A = ['./', 'index.html', 'app.css', 'app.js', 'db.js', 'firebase-config.js', 'manifest.json', 'icons/icon-192.png', 'icons/logo.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(A)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET') return;
  const same = u.origin === location.origin, cdn = /(^|\.)gstatic\.com$|^fonts\.googleapis\.com$/.test(u.host);
  if (!same && !cdn) return;                       // jangan campuri lalu lintas database
  // simpan hanya jawaban yang berhasil (atau opaque dari CDN), jangan simpan error 404/500
  const simpan = x => { if (x.ok || x.type === 'opaque') { const y = x.clone(); caches.open(C).then(c => c.put(r, y)); } return x; };
  const ikon = same && /\/icons\//.test(u.pathname);
  if (cdn || ikon) { e.respondWith(caches.match(r).then(h => h || fetch(r).then(simpan))); return; } // pustaka & ikon: cache dulu
  e.respondWith(fetch(r).then(simpan).catch(() => caches.match(r).then(h => h || caches.match('index.html')))); // aplikasi: terbaru dulu
});
