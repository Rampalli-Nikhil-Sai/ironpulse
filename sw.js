const CACHE = 'ironpulse-v63';
/* Asset URLs carry the release version (?v=63) and are precached
 * atomically with cache.addAll: a page can never pair a new shell with
 * stale scripts/styles from a previous release (the Android stale-mix
 * failure), because each release requests its own asset URLs. Bump
 * the version here, in index.html asset URLs, and in the
 * firebase-config import together on every cached-file change. */
const ASSETS = [
  './',
  'index.html',
  'css/fonts.css?v=63',
  'css/styles.css?v=63',
  'js/library.js?v=63',
  'js/logic.js?v=63',
  'js/guides.js?v=63',
  'js/app.js?v=63',
  'js/firebase-config.js?v=63',
  'js/firebase-sync.js?v=63',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-christmas.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return; /* Firebase/CDN: network */
  if (event.request.mode === 'navigate') {
    /* Fresh shell when online; cached shell offline. The shell's
     * versioned asset URLs then resolve to that release's files. */
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put('index.html', copy));
          return response;
        })
        .catch(() => caches.match('index.html'))
    );
    return;
  }
  /* Same-origin assets: cache-first from this release's precache.
   * Versioned URLs make a stale mix impossible; a cache miss (first
   * visit before install finished) falls back to network and fills. */
  event.respondWith(
    caches.match(event.request).then((cached) => cached ||
      fetch(event.request).then((response) => {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        return response;
      }))
  );
});
