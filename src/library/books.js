/**
 * Book model: geometry constants, derived fields and lookups.
 *
 * A book is one film on one year's shelf. It holds one or more viewings (`views`)
 * from that year. Its place is { year, row, x }:
 *   row – shelf row, numbered continuously across the room's bookcases (case * ROWS + bay * SHELVES + shelf)
 *   x   – left edge in shelf units (a shelf is SHELF_U units wide)
 */
import { films, room } from '../core/state.js';
import { todayISO, uuid } from '../core/util.js';
import { posterSet } from '../data/sample.js';
import { autoColor } from '../shelf/poster.js';
import { metrics } from '../shelf/spine.js';

/* Bookcase layout: 3 bays × 4 shelves per bookcase (matches the artwork, see shelf/rig.js). */
export const BAYS = 3, SHELVES = 4, ROWS = BAYS * SHELVES;
/* A shelf is 1000 units = 400 design pixels. Positions are stored in units so zoom never changes the layout. */
export const SHELF_U = 1000, U2PX = .4;
/* GAP: space between neighbours · TOUCH: books closer than this count as touching ·
   PLATE: bookend width · SNAP: drop this close to a neighbour/wall and it snaps · MAX_LEAN: steepest lean. */
export const GAP = .5, TOUCH = 3, PLATE = 18, SNAP = 16, MAX_LEAN = 12 * Math.PI / 180;

export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

/**
 * Which title the spine shows: the localized `title`, the `originalTitle`, or the `englishTitle`
 * (for a non-English film the user searched by its English name).
 */
export const shownName = f => f.spineName === 'title' ? f.title
  : f.spineName === 'english' ? (f.englishTitle || f.originalTitle) : f.originalTitle;
/** The other title shown under it: the original, or the localized one when the original is shown. */
export const otherName = f => f.spineName === 'title' ? f.originalTitle : f.title;
/** True when an English title exists and differs from both the localized and the original title. */
export const hasEnglishTitle = f => !!f.englishTitle && f.englishTitle !== f.originalTitle && f.englishTitle !== f.title;

/** Book thickness in shelf units. */
export const wU = f => f.T / U2PX;

export const caseOfRow = r => Math.floor(r / ROWS);
export const bayOfRow = r => Math.floor(r / SHELVES);

/** The year a book belongs to: its shelf, or (while not yet placed) its latest viewing. */
export const bookYear = f => f.place ? f.place.year : +f.views[f.views.length - 1].date.slice(0, 4);
export const inYear = y => films.filter(f => !f.deleted && f.place && f.place.year === y);
export const inRow = (r, y = room.year) => films.filter(f => !f.deleted && f.place && f.place.year === y && f.place.row === r && !f.carried);

/** The existing book for this film in a given year, if any (same-year rewatches join it). */
export const libraryBook = (id, y = room.year) =>
  films.find(f => f.id === id && !f.deleted && !f.test && (f.place || f.carried) && bookYear(f) === y);
/** Another book of the same film in year y. */
export const twin = (f, y) => films.find(o => o !== f && o.id === f.id && !o.deleted && !o.test && o.place && o.place.year === y);

/** Fields copied when a viewing moves to another year and needs its own book. */
export const APPEARANCE_KEYS = ['id', 'source', 'title', 'originalTitle', 'originalLanguage', 'englishTitle', 'overview', 'year', 'runtime', 'cast', 'directors', 'genres', 'countries', 'tmdbRating', 'tmdbVotes', 'imdbId', 'trailer', 'poster', 'posters', 'posterIdx',
  'spineName', 'spineTitle', 'template', 'colorMode', 'color'];

const byDate = (a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
export const sortViewsArr = vs => vs.sort(byDate);
export const sortViews = f => f.views.sort(byDate);

/** Fill in identity, defaults and derived geometry. Safe to call more than once. */
export function prep(f){
  /* Thickness follows runtime (clamped); height varies slightly per film but is stable across reloads.
     Proportions of a real hardback: about 10–20 % as thick as it is tall. */
  f.T = Math.round(Math.max(18, Math.min(36, (f.runtime || 100) * .19)));
  f.H = 146 + ((Math.abs(f.id) * 37) % 22);
  if(!f.cast) f.cast = [];
  if(!f.source) f.source = 'sample';
  if(!f.uid) f.uid = uuid();
  if(!f.createdAt) f.createdAt = new Date().toISOString();
  if(!f.updatedAt) f.updatedAt = f.createdAt;
  if(!f.posters) f.posters = f.poster ? posterSet(f.poster) : [];
  if(f.posterIdx === undefined) f.posterIdx = 0;
  if(!f.views || !f.views.length) f.views = [{ date: todayISO(), rating: 0, note: '' }];
  if(!f.colorMode) f.colorMode = f.color ? 'custom' : 'auto';
  if(f.colorMode === 'auto') f.color = autoColor(f);
  f.m = metrics(f);
  f.fit = { fs: 12, ls: '.04em', wrap: false, st: 100 };
}
