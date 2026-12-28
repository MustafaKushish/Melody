// Offline support: the app shell is cached; everything else (radio API, streams) goes to the network.
const CACHE = 'melody-v26';
const GEO_CACHE = 'melody-geo-v1';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css', 'css/design.css', 'css/fonts/archivo-latin.woff2', 'css/fonts/archivo-latin-ext.woff2',
  'js/app.js', 'js/db.js', 'js/icons.js', 'js/player.js', 'js/tags.js',
  'js/core.js', 'js/api.js', 'js/account.js', 'js/lyrics.js', 'js/foryou.js', 'js/studio.js',
  'js/catalog.js', 'js/share.js', 'js/demo-api.js', 'js/drive.js', 'js/drive-music.js', 'js/party.js', 'js/fitness.js', 'js/trainer.js', 'js/recognize.js', 'js/fingerprint.js', 'js/bpm.js', 'js/podcasts.js',
  'js/search.js', 'js/recap.js', 'js/connect.js', 'js/kids.js', 'js/a11y.js', 'js/meta.js', 'js/audius.js', 'js/jamendo.js', 'js/fx.js',
  'js/radio.js', 'js/library-data.js', 'js/library.js', 'js/sync.js', 'js/backup.js', 'js/admin.js',
  'js/archive.js', 'js/archive-data.js', 'js/weekly.js', 'js/weekly-data.js', 'js/together.js', 'js/listening.js', 'js/recap-data.js', 'js/feedback.js', 'js/native.js', 'js/alarm.js',
  'catalog/fingerprints.json',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => ![CACHE, GEO_CACHE].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Network first for our own files (so updates show up), cache as fallback when offline.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method === 'GET' && (url.hostname === 'tile.openstreetmap.org' || url.pathname.includes('/route/v1/') || url.hostname === 'nominatim.openstreetmap.org')) {
    const geoCache = url.hostname === 'tile.openstreetmap.org' ? 'first' : 'network';
    if (geoCache === 'first') {
      e.respondWith(caches.open(GEO_CACHE).then((c) => c.match(req).then((r) => r || fetch(req).then((res) => {
        if (res.ok) c.put(req, res.clone());
        return res;
      }))));
      return;
    }
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) caches.open(GEO_CACHE).then((c) => c.put(req, res.clone()));
      return res;
    }).catch(() => caches.open(GEO_CACHE).then((c) => c.match(req)).then((r) => r || new Response(JSON.stringify({ routes: [], error: 'offline' }), { status: 503, headers: { 'Content-Type': 'application/json' } }))));
    return;
  }
  // Account, payments, AI and lyrics always go to the server, never to the cache.
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/') || url.pathname.endsWith('.mp3')) return;
  if (req.headers.has('range')) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))),
  );
});
