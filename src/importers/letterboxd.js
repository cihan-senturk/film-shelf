/**
 * Import from Letterboxd's data export (Settings → Data → Export your data: a ZIP of CSV files).
 *
 *   diary.csv     one row per logged viewing: Watched Date, Name, Year, Rating (0.5–5), Rewatch
 *   reviews.csv   diary rows that have a review (the review becomes the viewing's note)
 *   watched.csv   every film marked watched, also without a date (used only if asked)
 *   ratings.csv   ratings of films (for the undated ones)
 *   watchlist.csv films to watch
 *
 * Steps: read → plan (films and viewings) → match each film on TMDB → apply (books on the shelves
 * of each viewing's year, placed in watch order; viewings already in the library are skipped).
 */
import { films, watchlist } from '../core/state.js';
import { uuid } from '../core/util.js';
import { searchMovies, spineNameFor } from '../data/catalog.js';
import { TEMPLATES } from '../data/sample.js';
import { libraryBook, prep, sortViews, wU } from '../library/books.js';
import { firstFit } from '../shelf/layout.js';
import { autoColor, ensurePosterColor } from '../shelf/poster.js';
import { readZip, parseCSV } from './files.js';
import { judge } from './letterboxd-plan.js';

const FILES = ['diary', 'reviews', 'watched', 'ratings', 'watchlist'];
const CONCURRENCY = 4;

/** Read the export: a ZIP, or the CSV files themselves. Returns { diary: [rows], … } (missing files: []). */

export async function readExport(fileList){
  const data = Object.fromEntries(FILES.map(k => [k, []]));
  for(const file of fileList){
    if(/\.zip$/i.test(file.name) || file.type === 'application/zip'){
      /* Only the top-level CSVs: the archive also holds lists, likes and deleted entries in folders. */
      const texts = await readZip(file, name => /^[^/]+\.csv$/i.test(name));
      for(const [name, text] of texts){ const k = kindOf(name); if(k) data[k] = parseCSV(text); }
    } else {
      const k = kindOf(file.name);
      if(k) data[k] = parseCSV(await file.text());
    }
  }
  return data;
}
const kindOf = name => FILES.find(k => name.toLowerCase().replace(/^.*\//, '') === k + '.csv') || null;

/** Find one film on TMDB: { status: 'ok' | 'unsure' | 'none', movie?, candidates } */
export async function matchOne(item){
  let found = [];
  try{
    /* English titles, as Letterboxd uses them; the year first narrows the search. */
    if(item.year) found = await searchMovies(item.name, null, { year: item.year, lang: 'en-US', raw: true });
    if(!found.length) found = await searchMovies(item.name, null, { lang: 'en-US', raw: true });
  }catch(e){ return { status: 'error', candidates: [] }; }
  const candidates = found.slice(0, 6);
  for(const want of ['ok', 'unsure']){
    const hit = candidates.find(r => judge(item, r) === want);
    if(hit) return { status: want, pick: hit.id, candidates };
  }
  return { status: candidates.length ? 'unsure' : 'none', pick: candidates.length ? candidates[0].id : null, candidates };
}

/** Run fn over items with a few requests in flight; onProgress(done, total). */
export async function pool(items, fn, onProgress, n = CONCURRENCY){
  let next = 0, done = 0;
  const worker = async () => {
    while(next < items.length){
      const k = next++;
      await fn(items[k], k);
      done++;
      if(onProgress) onProgress(done, items.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
}

/**
 * Put the matched films into the library. items: [{ name, views, movie }] (movie: full details).
 * Viewings already in the library (same film, same day) are skipped. Returns counts.
 */
export async function applyImport(items, wlItems, onProgress){
  const now = new Date().toISOString();
  const result = { books: 0, views: 0, skipped: 0, years: new Set(), watchlist: 0 };
  /* Colours come from the posters: sample them first (a few at a time). */
  const movies = [...new Map([...items, ...wlItems].map(it => [it.movie.id, it.movie])).values()];
  await pool(movies, m => ensurePosterColor(m, 0, 4000), onProgress, 6);

  /* All viewings in watch order, so each year's shelves fill up chronologically. */
  const all = items.flatMap(it => it.views.map(v => ({ it, v }))).sort((a, b) => a.v.date.localeCompare(b.v.date));
  for(const { it, v } of all){
    const y = +v.date.slice(0, 4), m = it.movie;
    let f = libraryBook(m.id, y);
    if(f && f.views.some(x => x.date === v.date)){ result.skipped++; continue; }
    if(f){ f.views.push({ ...v }); sortViews(f); f.updatedAt = now; result.views++; result.years.add(y); continue; }
    f = { ...structuredClone(m), views: [{ ...v }], spineName: spineNameFor(m, it.name), template: TEMPLATES[Math.abs(m.id) % 4], posterIdx: 0, colorMode: 'auto', createdAt: now, updatedAt: now };
    delete f.partial;
    prep(f);
    f.color = autoColor(f);
    const spot = firstFit(wU(f), y);
    f.place = { year: y, row: spot.row, x: spot.x };
    films.push(f);
    result.books++; result.views++; result.years.add(y);
  }
  for(const it of wlItems){
    if(watchlist.some(w => w.id === it.movie.id)) continue;
    const w = structuredClone(it.movie);
    delete w.partial;
    Object.assign(w, { uid: uuid(), spineName: spineNameFor(w, it.name), template: TEMPLATES[Math.abs(w.id) % 4], posterIdx: 0, colorMode: 'auto', addedAt: now });
    w.color = autoColor(w);
    watchlist.push(w);
    result.watchlist++;
  }
  return result;
}
