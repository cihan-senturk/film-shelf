/**
 * Service worker: keeps the app shell available offline.
 * Bump CACHE_VERSION on every release so clients drop the old shell.
 * Requests are served cache-first and refreshed in the background (stale-while-revalidate);
 * only same-origin GETs are handled. Film data from the API is not cached here.
 */
const CACHE_VERSION = 'film-shelf-v24';
/* Poster images from TMDB, kept across app versions so shelves stay illustrated offline. */
/* Posters are stored as CORS responses (TMDB's image server allows it). Opaque (no-cors) responses
   would be counted by Chrome as ~7 MB each against the storage quota, whatever their real size;
   v2 replaces the old cache that held them (it is deleted on activate). */
const IMAGE_CACHE = 'film-shelf-posters-v2';
const IMAGE_HOST = 'image.tmdb.org';
const MAX_IMAGES = 400;

const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/base.css',
  'css/detail.css',
  'css/fonts.css',
  'css/shelf.css',
  'css/story.css',
  'css/watch.css',
  'css/ui.css',
  'fonts/merriweather-italic.woff',
  'fonts/merriweather.woff',
  'img/bookcase.webp',
  'img/tmdb-logo.svg',
  'img/spines/bands-0-foil.webp',
  'img/spines/bands-0-mat.webp',
  'img/spines/bands-1-foil.webp',
  'img/spines/bands-1-mat.webp',
  'img/spines/label-0-foil.webp',
  'img/spines/label-0-mat.webp',
  'img/spines/label-1-foil.webp',
  'img/spines/label-1-mat.webp',
  'img/spines/leather-0-foil.webp',
  'img/spines/leather-0-mat.webp',
  'img/spines/leather-1-foil.webp',
  'img/spines/leather-1-mat.webp',
  'img/spines/plain-0-foil.webp',
  'img/spines/plain-0-mat.webp',
  'img/spines/plain-1-foil.webp',
  'img/spines/plain-1-mat.webp',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/icon.svg',
  'src/core/prefs.js',
  'src/core/state.js',
  'src/core/util.js',
  'src/config.js',
  'src/data/catalog.js',
  'src/data/sample.js',
  'src/db/store.js',
  'src/detail/book3d.js',
  'src/detail/panel.js',
  'src/forms/add.js',
  'src/forms/edit.js',
  'src/i18n/index.js',
  'src/i18n/tr.js',
  'src/library/books.js',
  'src/main.js',
  'src/search/search.js',
  'src/shelf/camera.js',
  'src/shelf/carry.js',
  'src/shelf/export.js',
  'src/shelf/layout.js',
  'src/shelf/poster.js',
  'src/shelf/rig.js',
  'src/shelf/room.js',
  'src/shelf/spine.js',
  'src/shelf/touch.js',
  'src/stats/enrich.js',
  'src/stats/story-export.js',
  'src/stats/story.js',
  'src/detail/trailer.js',
  'src/detail/facts.js',
  'src/detail/film-view.js',
  'src/ui/context.js',
  'src/watchlist/watchlist.js',
  'src/recs/score.js',
  'src/recs/recommend.js',
  'src/recs/recs-ui.js',
  'src/ui/icons.js',
  'src/importers/files.js',
  'src/importers/letterboxd-plan.js',
  'src/importers/letterboxd.js',
  'src/importers/imdb-plan.js',
  'src/importers/imdb.js',
  'src/importers/import-ui.js',
  'src/stats/summary.js',
  'src/stats/view.js',
  'src/ui/modal.js',
  'src/ui/rating.js',
  'src/ui/settings.js',
  'src/ui/share.js',
  'src/ui/toast.js',
  'src/years/years.js',
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    /* Make room first. An earlier version could fill the whole storage quota with posters (opaque
       responses are counted at ~7 MB each); with the quota full nothing below can be written, the
       install fails, and the old version — the one that clears nothing — stays in charge forever. */
    try{
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => k.startsWith('film-shelf-posters') && k !== IMAGE_CACHE).map(k => caches.delete(k)));
    }catch(e){ /* storage unavailable */ }
    /* The app shell for offline use. If it still can't be stored, install anyway: pages then come
       from the network, and activate still clears the old copies. */
    try{ await (await caches.open(CACHE_VERSION)).addAll(SHELL); }catch(e){ /* next version tries again */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('film-shelf-') && k !== CACHE_VERSION && k !== IMAGE_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if(req.method !== 'GET') return;
  const url = new URL(req.url);
  /* Posters shown in <img> (no-cors) are cached; CORS reads for colour sampling go to the network.
     They come through the Worker (/v1/img/…) or, as a fallback, from TMDB directly. */
  if(url.hostname === IMAGE_HOST || (url.origin !== location.origin && url.pathname.startsWith('/v1/img/'))){
    if(req.mode === 'no-cors') event.respondWith(posterImage(req, event));
    return;
  }
  if(url.origin !== location.origin) return;
  event.respondWith(caches.open(CACHE_VERSION).then(async cache => {
    const cached = await cache.match(req, { ignoreSearch: true });
    const fresh = fetch(req).then(res => {
      if(res.ok) cache.put(req, res.clone()).catch(() => {});   // a full quota must not break the page
      return res;
    }).catch(() => cached);
    return cached || fresh;
  }));
});

/**
 * A poster: from the cache when it was seen before, otherwise from TMDB — handed to the page as soon
 * as it arrives. Storing it happens afterwards and may fail (a full quota) without the page noticing.
 */
async function posterImage(req, event){
  let cache = null;
  try{
    cache = await caches.open(IMAGE_CACHE);
    const hit = await cache.match(req.url);
    if(hit) return hit;
  }catch(e){ /* storage unavailable: straight to the network */ }
  let res;
  try{
    /* A readable (CORS) copy: stored and counted at its real size. */
    /* At an address of its own: an earlier plain <img> load may have left a copy of the poster in
       the HTTP cache without the CORS header (TMDB sends it only when asked), and reading through
       that copy fails. */
    res = await fetch(req.url + (req.url.includes('?') ? '' : '?cors=1'), { mode: 'cors', credentials: 'omit' });
  }catch(e){
    return fetch(req);              // shown as before, just not stored
  }
  if(res.ok && cache) event.waitUntil(cache.put(req.url, res.clone()).then(trimSoon).catch(() => {}));
  return res;
}

/** Keep the poster cache bounded (oldest out beyond MAX_IMAGES); checked every 25 new posters, not each one. */
let storedSinceTrim = 0;
function trimSoon(){
  if(++storedSinceTrim < 25) return;
  storedSinceTrim = 0;
  return caches.open(IMAGE_CACHE).then(async cache => {
    const keys = await cache.keys();
    for(let i = 0; i < keys.length - MAX_IMAGES; i++) await cache.delete(keys[i]);
  });
}
