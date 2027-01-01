// SuomiT service worker: offline-first app shell. Bump VERSION on every release.
const VERSION = 'suomit-v31';
importScripts('js/clipdb.js'); // self.clipDB: voice clips in IndexedDB
// Speech clips (audio/<xx>/<hash>.mp3) are immutable (content-addressed). They are kept in IndexedDB (js/clipdb.js),
// filled as clips are played, never precached. (Older versions kept them in the Cache API cache 'suomit-audio',
// which activate deletes: thousands of entries in Cache Storage made every cold start on iPhone take seconds.)
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'css/practice.css',
  'css/shop.css',
  'js/app.js',
  'js/audio.js',
  'js/calendar.js',
  'js/chest.js',
  'js/exercises.js',
  'js/fi.js',
  'js/gamify.js',
  'js/icons.js', 'js/install.js',
  'js/lexicon.js',
  'js/mascots.js',
  'js/offline.js',
  'js/viewport.js',
  'js/views/twisters.js',
  'data/twisters.js',
  'js/plan.js',
  'js/practice.js',
  'js/session.js',
  'js/srs.js',
  'js/store.js',
  'js/ui.js',
  'js/views/home.js',
  'js/views/me.js',
  'js/views/path.js',
  'js/views/read.js',
  'js/views/words.js',
  'js/i18n.js',
  'js/clipdb.js',
  'js/tutorial.js',
  'js/sentences.js',
  'data/glossary.js',
  'i18n/nl/index.js',
  'i18n/nl/ui.js',
  'i18n/nl/words.js',
  'i18n/nl/readings.js',
  'i18n/nl/course.js',
  'i18n/nl/practice-m1a.js',
  'i18n/nl/practice-m1b.js',
  'i18n/nl/practice-m2.js',
  'i18n/nl/practice-m34.js',
  'i18n/es/index.js',
  'i18n/es/ui.js',
  'i18n/es/words.js',
  'i18n/es/readings.js',
  'i18n/es/course.js',
  'i18n/es/practice-m1a.js',
  'i18n/es/practice-m1b.js',
  'i18n/es/practice-m2.js',
  'i18n/es/practice-m34.js',
  'i18n/pt/index.js',
  'i18n/pt/ui.js',
  'i18n/pt/words.js',
  'i18n/pt/readings.js',
  'i18n/pt/course.js',
  'i18n/pt/practice-m1a.js',
  'i18n/pt/practice-m1b.js',
  'i18n/pt/practice-m2.js',
  'i18n/pt/practice-m34.js',
  'data/audio-index.js',
  'data/course.js',
  'data/grammar.js',
  'data/readings.js',
  'data/resources.js',
  'data/verbs.js',
  'data/vocab.js',
  'data/practice/index.js',
  'data/practice/tr.js',
  'data/practice/m1a.js',
  'data/practice/m1b.js',
  'data/practice/m2.js',
  'data/practice/m34.js',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-180.png',
  'icons/favicon-32.png',
  'icons/maskable-512.png', 'fonts/bungee.woff2'];
// cache: 'reload' so a new version never precaches a stale copy from the browser's HTTP cache
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  // Every older SuomiT cache goes, including the old voice-clip cache: thousands of entries in Cache Storage made
  // Safari take seconds before it could open the app (clips now live in IndexedDB and come back as they play, or all
  // at once with Settings → Offline). Only 'suomit-' caches: other apps on the same github.io origin keep theirs.
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('suomit-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// "Download everything" (js/offline.js) asks for the app files again, in case the browser dropped this cache.
self.addEventListener('message', e => {
  // only what is missing, and fresh from the server (never an older or newer release from the HTTP cache)
  if (e.data === 'precache') e.waitUntil(caches.open(VERSION).then(c => c.keys().then(ks => {
    const have = new Set(ks.map(r => new URL(r.url).pathname));
    return c.addAll(SHELL.filter(u => !have.has(new URL(u, location).pathname)).map(u => new Request(u, { cache: 'reload' })));
  })).catch(() => { }));
});
function ranged(req, res) {
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  if (!m || res.status !== 200) return res;
  return res.arrayBuffer().then(buf => {
    const size = buf.byteLength;
    const start = m[1] ? +m[1] : Math.max(0, size - +m[2]), end = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
    return new Response(buf.slice(start, end + 1), { status: 206, headers: {
      'Content-Type': 'audio/mpeg', 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes' } });
  });
}
// Our own files: cache first (see below).
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // the bulk download (js/offline.js) goes straight to the network: the page stores those clips itself, all at once
  if (u.origin === location.origin && u.searchParams.has('dl')) return;
  if (u.origin === location.origin && /\/audio\/[0-9a-f]{2}\/[0-9a-f]{12}\.mp3$/.test(u.pathname)) {
    // Stored clip first (IndexedDB), else the network, which is then kept.
    // Always the whole clip (status 200); Safari's Range requests get a 206 cut from it.
    const key = u.pathname, mp3 = b => new Response(b, { headers: { 'Content-Type': 'audio/mpeg' } });
    e.respondWith(self.clipDB.get(key).catch(() => null)
      .then(b => b ? mp3(b) : fetch(key).then(res => {
        if (res.status === 200) e.waitUntil(res.clone().blob().then(b => self.clipDB.put(key, b)).catch(() => { }));
        return res;
      }))
      .then(r => ranged(e.request, r)));
  } else if (u.origin === location.origin) {
    // App files: cache first, so the app opens instantly (also offline and on slow mobile data). Every release has
    // a new VERSION, whose install step downloads the new files; the page then reloads into it (js/app.js).
    e.respondWith(caches.open(VERSION).then(c => c.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).then(r => {
      if (r.ok && r.type === 'basic') c.put(e.request, r.clone());
      return r;
    }).catch(() => e.request.mode === 'navigate' ? c.match('index.html') : Response.error()))));
  }
});
