/**
 * Film catalog: search and details.
 *
 * With CONFIG.apiBase set, requests go to the Film Shelf Worker (which calls TMDB). Without it,
 * the small sample catalog in data/sample.js answers instead, with the same shapes:
 *
 *   SearchResult { id, title, originalTitle, originalLanguage, year, posters: [Poster], partial: true }
 *   Movie        { id, title, originalTitle, originalLanguage, englishTitle, year, runtime, cast, imdbId, posters, source }
 *   Poster       { path, kind, lang } for TMDB images, or a CSS-drawn placeholder for samples
 */
import { CONFIG, DEMO } from '../config.js';
import { intlLocale } from '../i18n/index.js';
import { matchScore, norm } from '../core/util.js';
import { catalog } from './sample.js';

const TIMEOUT_MS = 10000;
const details = new Map();   // id → Movie (session cache)

/** Real films: through the Worker, or from the embedded demo set. */
export const isLive = () => !!(DEMO || CONFIG.apiBase);
export const isDemo = () => !!DEMO;

/** code: 'offline' (no connection) | 'unavailable' (API down or misconfigured) | 'not_found' */
export class CatalogError extends Error {
  constructor(code){ super(code); this.code = code; }
}

/* ---------- Saving requests ----------
   Every call to the Worker counts against its free daily allowance (100,000 requests a day for
   everybody together), cached answers included. So answers are kept in this browser too:
   repeated questions are answered here and never reach the Worker. */
const STORE_PREFIX = 'fs.api:', STORE_MAX = 400;
const TTL = { search: 3 * 86400e3, movie: 30 * 86400e3, recs: 7 * 86400e3, watch: 12 * 3600e3 };
const memory = new Map();             // this session (also searches typed again while editing a query)

function recall(key){
  if(memory.has(key)) return memory.get(key);
  try{
    const raw = localStorage.getItem(STORE_PREFIX + key);
    if(!raw) return undefined;
    const { t, d } = JSON.parse(raw);
    if(Date.now() > t){ localStorage.removeItem(STORE_PREFIX + key); return undefined; }
    memory.set(key, d);
    return d;
  }catch(e){ return undefined; }
}

function keep(key, data, ttl){
  memory.set(key, data);
  try{
    localStorage.setItem(STORE_PREFIX + key, JSON.stringify({ t: Date.now() + ttl, d: data }));
  }catch(e){
    /* Full: drop the oldest half of our entries and try once more. */
    pruneStore(true);
    try{ localStorage.setItem(STORE_PREFIX + key, JSON.stringify({ t: Date.now() + ttl, d: data })); }catch(e2){ /* memory only */ }
  }
}

/** Keep at most STORE_MAX answers (expired ones first, then those expiring soonest). */
function pruneStore(half){
  try{
    const keys = Object.keys(localStorage).filter(k => k.startsWith(STORE_PREFIX));
    if(!half && keys.length <= STORE_MAX) return;
    const byExpiry = keys.map(k => { try{ return [k, JSON.parse(localStorage.getItem(k)).t]; }catch(e){ return [k, 0]; } }).sort((a, b) => a[1] - b[1]);
    const drop = half ? Math.ceil(byExpiry.length / 2) : byExpiry.length - STORE_MAX;
    byExpiry.slice(0, drop).forEach(([k]) => localStorage.removeItem(k));
  }catch(e){ /* storage unavailable */ }
}
pruneStore(false);

/** A Worker call answered from this browser when it was asked before (within ttl). */
async function cachedApi(kind, path, params, signal){
  const key = path + '?' + new URLSearchParams(params).toString();
  const hit = recall(key);
  if(hit !== undefined) return structuredClone(hit);
  const data = await api(path, params, signal);
  keep(key, data, TTL[kind]);
  return structuredClone(data);
}

async function api(path, params, signal){
  const url = new URL(CONFIG.apiBase + path);
  for(const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  if(!navigator.onLine) throw new CatalogError('offline');
  let res;
  try{
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout, credentials: 'omit' });
  }catch(e){
    if(signal && signal.aborted) throw e;                 // superseded by a newer request
    throw new CatalogError(navigator.onLine ? 'unavailable' : 'offline');
  }
  if(res.status === 404) throw new CatalogError('not_found');
  if(!res.ok) throw new CatalogError('unavailable');
  return res.json();
}

/**
 * Search by title. `signal` cancels a request that a newer keystroke made obsolete.
 * opts.year narrows to a release year; opts.lang asks for titles in another language (e.g. 'en-US').
 * Results keep TMDB's order (opts.raw) or are ranked for the add form.
 */
export async function searchMovies(query, signal, opts = {}){
  if(DEMO){
    const q = norm(query);
    return DEMO.movies.map(m => ({ m, s: Math.max(...[m.title, m.originalTitle, m.englishTitle].map(t => t ? matchScore(t, q) : 0)) }))
      .filter(r => r.s > 0).sort((a, b) => b.s - a.s).slice(0, 12).map(r => ({ ...structuredClone(r.m), source: 'tmdb' }));
  }
  if(!isLive()){
    const q = norm(query);
    return catalog.map(e => ({ e, s: Math.max(matchScore(e.title, q), matchScore(e.originalTitle, q)) }))
      .filter(r => r.s > 0).sort((a, b) => b.s - a.s || b.e.year - a.e.year).slice(0, 8).map(r => r.e);
  }
  const data = await cachedApi('search', '/v1/search', { q: query.trim(), lang: opts.lang || intlLocale(), ...(opts.year ? { year: opts.year } : {}) }, signal);
  return (opts.raw ? data.results : rank(data.results, query)).map(r => ({
    id: r.id, title: r.title, originalTitle: r.originalTitle, originalLanguage: r.originalLanguage, year: r.year,
    posters: r.posterPath ? [{ path: r.posterPath, kind: 'original' }] : [], cast: [], partial: true,
  }));
}

/**
 * TMDB also matches alternative titles, so a search like "spirited away" can list small
 * documentaries above the film itself. Exact and prefix title matches come first; otherwise
 * TMDB's order is blended with popularity (when the Worker provides it).
 */
function rank(results, query){
  const q = norm(query);
  const textScore = r => Math.max(...[r.title, r.originalTitle].map(t => {
    const n = norm(t || '');
    return n === q ? 100 : n.startsWith(q) ? 10 : 0;
  }));
  return results
    .map((r, i) => ({ r, s: textScore(r) + Math.log10(1 + (r.popularity || 0)) * 3 - i * .4 }))
    .sort((a, b) => b.s - a.s)
    .map(x => x.r);
}

/** Full details of one film (cached for the session). */
export async function getMovie(id){
  if(DEMO){
    const m = DEMO.movies.find(x => x.id === id);
    if(m) return { ...structuredClone(m), source: 'tmdb' };
    /* A suggested film: the demo only has what the recommendation list carried. */
    const r = Object.values(DEMO.recs || {}).flat().find(x => x.id === id);
    if(r) return { ...demoListItem(r), partial: undefined, runtime: null, directors: [], genres: [] };
    throw new CatalogError('not_found');
  }
  if(!isLive()) return structuredClone(catalog.find(e => e.id === id));
  if(!details.has(id)){
    const m = await cachedApi('movie', `/v1/movie/${id}`, { lang: intlLocale() });
    details.set(id, { ...m, cast: m.cast || [], posters: m.posters || [], source: 'tmdb' });
  }
  return structuredClone(details.get(id));
}

/**
 * The TMDB id of the film with this IMDb id ("tt…"), or null when TMDB has no such film.
 * Throws CatalogError('not_found') when the Worker predates this lookup.
 */
export async function findByImdb(imdbId){
  if(DEMO){ const m = DEMO.movies.find(x => x.imdbId === imdbId); return m ? m.id : null; }
  if(!isLive() || !/^tt\d+$/.test(imdbId || '')) return null;
  return (await cachedApi('movie', `/v1/find/imdb/${imdbId}`, {})).id || null;
}

const recCache = new Map();   // id → recommendations (session cache)

/**
 * Films that people who liked film `id` also liked (TMDB), as search-like results with
 * voteAverage / voteCount / popularity. null without a live catalog (the recommender then uses the
 * local catalogue).
 */
export async function getRecommendations(id){
  if(DEMO){
    const list = DEMO.recs && DEMO.recs[id];
    return list ? list.map(r => demoListItem(r)) : null;
  }
  if(!isLive() || id < 0) return null;
  if(!recCache.has(id)){
    recCache.set(id, cachedApi('recs', `/v1/movie/${id}/recommendations`, { lang: intlLocale() }).then(d => d.results.map(r => ({
      id: r.id, title: r.title, originalTitle: r.originalTitle, originalLanguage: r.originalLanguage, year: r.year,
      posters: r.posterPath ? [{ path: r.posterPath, kind: 'original' }] : [], cast: [], partial: true,
      popularity: r.popularity || 0, voteAverage: r.voteAverage, voteCount: r.voteCount || 0,
    }))).catch(e => { recCache.delete(id); throw e; }));
  }
  return recCache.get(id);
}

/** A recommendation embedded in the demo, in the shape of a search result. */
const demoListItem = r => ({
  id: r.id, title: r.title, originalTitle: r.originalTitle, originalLanguage: r.originalLanguage, year: r.year,
  posters: r.posterPath ? [{ path: r.posterPath, kind: 'original' }] : [], cast: [], partial: true, source: 'tmdb',
  popularity: r.popularity || 0, voteAverage: r.voteAverage, voteCount: r.voteCount || 0,
});

/** The films the app knows without a live catalog (embedded demo set or sample catalogue). */
export const localCatalog = () => (DEMO ? DEMO.movies.map(m => ({ ...m, source: 'tmdb' })) : catalog);

const watching = new Map();   // id → where-to-watch (session cache)

/**
 * Where a film can be watched in Turkey: { link, stream, free, rent, buy } (providers: { id, name, logo })
 * or null when unknown (sample films, demo without data, offline).
 */
export async function getWatch(id){
  if(DEMO) return (DEMO.watch && DEMO.watch[id]) || null;
  if(!isLive()) return null;
  if(!watching.has(id)) watching.set(id, cachedApi('watch', `/v1/movie/${id}/watch`, { region: WATCH_REGION }).catch(e => { watching.delete(id); throw e; }));
  return watching.get(id);
}
export const WATCH_REGION = 'TR';

/** Which title the user searched by: the spine shows the title in the language they typed. */
export function spineNameFor(entry, query){
  const q = norm(query);
  const title = matchScore(entry.title, q), original = matchScore(entry.originalTitle, q);
  const english = entry.englishTitle && entry.englishTitle !== entry.originalTitle ? matchScore(entry.englishTitle, q) : 0;
  if(english > title && english > original) return 'english';
  return original > title ? 'original' : 'title';
}
