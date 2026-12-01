/**
 * Service worker: keeps the app shell available offline.
 * Bump CACHE_VERSION on every release so clients drop the old shell.
 * Requests are served cache-first and refreshed in the background (stale-while-revalidate);
 * only same-origin GETs are handled. Film data from the API is not cached here.
 */
const CACHE_VERSION = 'film-shelf-v16';
/* Poster images from TMDB, kept across app versions so shelves stay illustrated offline. */
const IMAGE_CACHE = 'film-shelf-posters';
const IMAGE_HOST = 'image.tmdb.org';
const MAX_IMAGES = 600;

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
  'src/importers/import-ui.js',
  'src/stats/summary.js',
  'src/stats/view.js',
  'src/ui/modal.js',
  'src/ui/rating.js',
  'src/ui/settings.js',
  'src/ui/toast.js',
  'src/years/years.js',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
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
  /* Posters shown in <img> (no-cors) are cached; CORS reads for colour sampling go to the network. */
  if(url.hostname === IMAGE_HOST){
    if(req.mode === 'no-cors') event.respondWith(posterImage(req));
    return;
  }
  if(url.origin !== location.origin) return;
  event.respondWith(caches.open(CACHE_VERSION).then(async cache => {
    const cached = await cache.match(req, { ignoreSearch: true });
    const fresh = fetch(req).then(res => {
      if(res.ok) cache.put(req, res.clone());
      return res;
    }).catch(() => cached);
    return cached || fresh;
  }));
});

async function posterImage(req){
  const cache = await caches.open(IMAGE_CACHE);
  const hit = await cache.match(req);
  if(hit) return hit;
  const res = await fetch(req);
  if(res.ok || res.type === 'opaque'){
    await cache.put(req, res.clone());
    trimImages(cache);
  }
  return res;
}

/** Keep the poster cache bounded: drop the oldest entries beyond MAX_IMAGES. */
async function trimImages(cache){
  const keys = await cache.keys();
  for(let i = 0; i < keys.length - MAX_IMAGES; i++) await cache.delete(keys[i]);
}
