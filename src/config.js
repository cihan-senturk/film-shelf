/**
 * Deployment settings.
 *
 * apiBase: URL of the Film Shelf Worker (see worker/README.md), without a trailing slash,
 *          e.g. 'https://film-shelf-api.your-name.workers.dev'.
 *          Empty: the app runs on the small built-in sample catalog (development, demos).
 *
 * Tests can override these before the app loads by setting window.__FILM_SHELF_CONFIG__.
 */
const DEFAULTS = {
  apiBase: 'https://film-shelf-api.cihansenturk45.workers.dev',
  showWelcome: true,       // first-visit dialog (tests turn it off)
};

export const CONFIG = { ...DEFAULTS, ...(globalThis.__FILM_SHELF_CONFIG__ || {}) };

/**
 * Offline demo of the TMDB mode, injected only into the single-file preview build
 * (tools/build-demo.py + tools/build-preview.mjs --demo): { movies: [Movie], images: { 'w342/x.jpg': dataURL } }.
 */
export const DEMO = globalThis.__FILM_SHELF_DEMO__ || null;

/**
 * Where TMDB images come from. Sizes used: w92 (colour sampling), w185 (thumbnails), w342 (shelf),
 * w780 (detail). Through the Worker when there is one: some networks refuse connections to
 * image.tmdb.org but reach Cloudflare. TMDB_IMG_DIRECT is the fallback when the Worker fails.
 */
export const TMDB_IMG_DIRECT = 'https://image.tmdb.org/t/p/';
export const TMDB_IMG = CONFIG.apiBase ? CONFIG.apiBase + '/v1/img/' : TMDB_IMG_DIRECT;
