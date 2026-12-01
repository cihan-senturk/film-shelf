/**
 * Recommendations for this library: "For you" (from all your favourites) and "If you liked this"
 * (from one film). Films you watched, plan to watch, or dismissed are never suggested.
 */
import { getPref, setPref } from '../core/prefs.js';
import { films, watchlist } from '../core/state.js';
import { getMovie, getRecommendations, isLive, localCatalog } from '../data/catalog.js';
import { shownName } from '../library/books.js';
import { addToWatchlist } from '../watchlist/watchlist.js';
import { combine, localSimilar, pickSeeds } from './score.js';

const SEED_CONCURRENCY = 4;

/** Films not to suggest: watched (any year), on the watchlist, or dismissed with "not interested". */
export function excluded(){
  return new Set([
    ...films.filter(f => !f.deleted && f.place).map(f => f.id),
    ...watchlist.map(w => w.id),
    ...(getPref('dismissedRecs') || []),
  ]);
}

export function dismiss(id){
  const list = getPref('dismissedRecs') || [];
  if(!list.includes(id)) setPref('dismissedRecs', [...list, id].slice(-500));
  cache = null;
}

/**
 * One entry per film (a film watched in several years has a book per year): its viewings merged.
 * With the real catalog, only real films count: the sample books would lead to made-up films.
 */
function libraryFilms(){
  const byId = new Map();
  films.filter(f => !f.deleted && f.place && !f.test && (!isLive() || f.source === 'tmdb')).forEach(f => {
    const e = byId.get(f.id);
    if(e) e.views = [...e.views, ...f.views];
    else byId.set(f.id, { ...f, title: shownName(f), views: [...f.views] });
  });
  return [...byId.values()];
}

/** The seed's list: TMDB's recommendations, or the local catalogue without a live catalog. */
async function listFor(book){
  if(isLive() && book.source !== 'tmdb') return [];
  try{
    const recs = await getRecommendations(book.id);
    if(recs) return recs;
  }catch(e){ return []; }
  return localSimilar(book, localCatalog());
}

let cache = null;
const signature = () => [films.length, films.reduce((d, f) => (f.updatedAt > d ? f.updatedAt : d), ''), films.filter(f => f.deleted).length,
  watchlist.length, (getPref('dismissedRecs') || []).length].join('|');

/**
 * "For you": [{ movie, score, because: [seed titles] }]. Cached until the library changes.
 * Returns { items, seeds } (seeds: how many favourites it is based on).
 */
export async function forYou(limit = 20){
  const sig = signature();
  if(cache && cache.sig === sig) return cache.result;
  const seeds = pickSeeds(libraryFilms());
  const lists = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(SEED_CONCURRENCY, seeds.length) }, async () => {
    while(next < seeds.length){
      const seed = seeds[next++];
      lists.push({ seed, recs: await listFor(seed.book) });
    }
  }));
  const result = { items: combine(lists, excluded(), limit), seeds: seeds.length };
  cache = { sig, result };
  return result;
}

/** "If you liked this": films recommended from one book, minus the excluded ones. */
export async function alsoLiked(f, n = 8){
  const ex = excluded();
  return (await listFor(f)).filter(m => !ex.has(m.id)).slice(0, n);
}

/** Put a suggested film on the watchlist (its full details are fetched first). */
export async function addRecToWatchlist(m){
  const full = m.partial ? await getMovie(m.id) : m;
  const ok = await addToWatchlist(full, 'title');
  cache = null;
  return ok;
}
