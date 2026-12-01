/**
 * Letterboxd import, the pure part: turning the export's rows into films and viewings, and judging
 * search results. (No browser APIs here, so it is unit-tested in Node.)
 */
import { norm, todayISO } from '../core/util.js';

/** Letterboxd stars (0.5–5) → stored rating (0–20, i.e. 2 × the 0–10 score). */
export const toRating = stars => (stars ? Math.round(parseFloat(stars) * 4) : 0) || 0;
/** One film across the files: Letterboxd's diary and review rows have their own URIs, so name + year it is. */
const filmKey = r => norm(r.Name || '') + '|' + (r.Year || '');
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');

/**
 * Films and viewings to import.
 *   films: [{ key, name, year, views: [{ date, rating, note }], dated }]
 *   undated: films marked watched with no diary entry (date: when they were logged on Letterboxd)
 *   watchlist: [{ key, name, year }]
 */
export function planImport(data, today = todayISO()){
  const byKey = new Map();
  const film = r => {
    const key = filmKey(r);
    if(!byKey.has(key)) byKey.set(key, { key, name: r.Name, year: +r.Year || null, views: [], dated: false });
    return byKey.get(key);
  };
  /* Reviews are diary rows with text; match them to their diary row by film and date. */
  const reviews = new Map();
  data.reviews.forEach(r => reviews.set(filmKey(r) + '@' + (r['Watched Date'] || r.Date), r.Review || ''));
  const seen = new Set();
  data.diary.forEach(r => {
    const date = isDate(r['Watched Date']) ? r['Watched Date'] : r.Date;
    if(!isDate(date) || date > today || !r.Name) return;
    const f = film(r), id = f.key + '@' + date;
    if(seen.has(id)) return;                                        // the same viewing logged twice
    seen.add(id);
    f.dated = true;
    f.views.push({ date, rating: toRating(r.Rating), note: (reviews.get(id) || '').trim() });
  });
  const ratings = new Map(data.ratings.map(r => [filmKey(r), toRating(r.Rating)]));
  const undated = [];
  data.watched.forEach(r => {
    if(!r.Name || byKey.has(filmKey(r)) || !isDate(r.Date)) return;
    undated.push({ key: filmKey(r), name: r.Name, year: +r.Year || null, views: [{ date: r.Date, rating: ratings.get(filmKey(r)) || 0, note: '' }], dated: false });
  });
  const watched = new Set([...byKey.keys(), ...undated.map(f => f.key)]);
  const wl = data.watchlist.filter(r => r.Name && !watched.has(filmKey(r))).map(r => ({ key: filmKey(r), name: r.Name, year: +r.Year || null, views: [] }));
  const list = [...byKey.values()];
  list.forEach(f => f.views.sort((a, b) => a.date.localeCompare(b.date)));
  return { films: list, undated, watchlist: wl, viewings: list.reduce((n, f) => n + f.views.length, 0) };
}

/**
 * How sure a search result is: 'ok' when the (English or original) title and the year agree,
 * 'unsure' when only one of them does, null when neither.
 */
export function judge(item, r){
  const n = norm(item.name), titles = [r.title, r.originalTitle, r.englishTitle].map(x => norm(x || ''));
  const sameTitle = titles.includes(n);
  const yearOk = !item.year || !r.year || Math.abs(r.year - item.year) <= 1;
  if(sameTitle && yearOk) return 'ok';
  if(sameTitle || (yearOk && r.year === item.year)) return 'unsure';
  return null;
}

