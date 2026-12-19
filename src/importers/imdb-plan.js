/**
 * IMDb import, the pure part (no browser APIs; unit-tested in Node).
 *
 * IMDb exports CSV files from "Your ratings" and from the watchlist and other lists. Each row has
 * the title's IMDb id (Const, "tt…"), so films are found on TMDB exactly, not by name. IMDb keeps
 * no viewing dates: the date a film was rated stands in for when it was watched.
 *
 *   ratings:   Const, Your Rating (1–10), Date Rated, Title, Original Title, Title Type, Year, …
 *   lists:     Position, Const, Created, …, Title, Title Type, Year, … (+ Your Rating if rated)
 */
import { todayISO } from '../core/util.js';

/** Title types that are films (IMDb's old and new spellings); series, episodes, games… are left out. */
const FILM_TYPES = new Set(['movie', 'feature film', 'tvmovie', 'tv movie', 'short', 'video', 'tvspecial', 'tv special']);

/** A row's value by column name, whatever its case or spacing ("Your Rating" / "your rating"). */
function col(row, ...names){
  for(const k of Object.keys(row)){
    const n = k.toLowerCase().replace(/[^a-z]/g, '');
    if(names.includes(n)) return row[k];
  }
  return '';
}

/** "2023-04-01", "2023-04-01T…" or "Fri Mar 6 00:00:00 2009" → "2023-04-01" (null if unreadable). */
export function isoDate(s){
  if(!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if(m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(s.replace(/\s+/g, ' '));
  if(isNaN(d)) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const isFilm = row => {
  const type = col(row, 'titletype').trim().toLowerCase();
  return !type || FILM_TYPES.has(type);
};

/** A ratings export, or a list (watchlist / custom list)? Lists have a position and a "created" date. */
export const isList = rows => rows.length > 0 && Object.keys(rows[0]).some(k => /^(position|created)$/i.test(k.trim()));

/**
 * Films, viewings and the watchlist from IMDb files.
 * files: [{ name, rows }]. Rated rows (in any file) become viewings dated by "Date Rated";
 * unrated rows of lists become the watchlist. Returns the same plan shape as the Letterboxd import
 * plus `skipped` (series and other non-films) and `lists` (names of the list files).
 */
export function planImdb(files, today = todayISO()){
  const byId = new Map(), skipped = new Set(), wl = new Map(), lists = [];
  for(const { name, rows } of files){
    const list = isList(rows);
    if(list) lists.push(name);
    for(const r of rows){
      const id = col(r, 'const').trim();
      if(!/^tt\d+$/.test(id)) continue;
      if(!isFilm(r)){ skipped.add(id); continue; }
      const title = col(r, 'title').trim(), original = col(r, 'originaltitle').trim();
      const year = +col(r, 'year') || null;
      const rating = Math.round(parseFloat(col(r, 'yourrating')) || 0);
      const date = isoDate(col(r, 'daterated')) || (list ? null : isoDate(col(r, 'created', 'dateadded')));
      const item = { key: id, imdbId: id, name: title || original, originalName: original, year };
      if(rating >= 1 && date && date <= today){
        const f = byId.get(id) || { ...item, views: [], dated: true };
        if(!f.views.some(v => v.date === date)) f.views.push({ date, rating: Math.min(10, rating) * 2, note: '' });
        byId.set(id, f);
      } else if(list && !wl.has(id)){
        wl.set(id, { ...item, views: [] });
      }
    }
  }
  const films = [...byId.values()];
  films.forEach(f => f.views.sort((a, b) => a.date.localeCompare(b.date)));
  return {
    films, undated: [],
    watchlist: [...wl.values()].filter(w => !byId.has(w.key)),
    viewings: films.reduce((n, f) => n + f.views.length, 0),
    skipped: skipped.size, lists,
  };
}

