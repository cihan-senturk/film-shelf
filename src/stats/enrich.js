/**
 * Books added before the Worker returned genres, directors, countries and the TMDB rating lack them.
 * Before a summary is computed, fetch those details once per book (cached at the edge) and store them.
 */
import { getMovie } from '../data/catalog.js';
import { scheduleSave } from '../db/store.js';

const FIELDS = ['directors', 'genres', 'countries', 'tmdbRating', 'tmdbVotes', 'originalLanguage', 'englishTitle', 'imdbId'];
const PARALLEL = 4;

export const needsDetails = f => f.source === 'tmdb' && !Array.isArray(f.genres);

/** Fill in missing details; onProgress(done, total). Resolves to { total, failed }. */
export async function enrichBooks(books, onProgress){
  const todo = books.filter(needsDetails), queue = [...todo];
  let done = 0, failed = 0;
  const run = async () => {
    while(queue.length){
      const f = queue.shift();
      try{
        const m = await getMovie(f.id);
        if(Array.isArray(m.genres)){
          for(const k of FIELDS) if(m[k] !== undefined && m[k] !== null) f[k] = m[k];
          if((m.cast || []).length > (f.cast || []).length) f.cast = m.cast;
        } else failed++;          // the deployed Worker predates these fields
      }catch(e){ failed++; }
      done++;
      if(onProgress) onProgress(done, todo.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, todo.length) }, run));
  if(todo.length - failed > 0) scheduleSave();
  return { total: todo.length, failed };
}
