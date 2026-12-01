/**
 * Recommendations, the pure part (no browser APIs; unit-tested in Node).
 *
 * The films you loved ("seeds") each bring TMDB's list of films people also liked. A film that
 * turns up for several of your favourites, high in their lists, and for the ones you rated highest,
 * comes first. Well-rated films get a small lift and very popular ones a small damping, so the list
 * isn't just this year's blockbusters.
 */

const LOVED = 7;          // a seed: your average score at least this (0–10)
const MAX_SEEDS = 12;

const scoreOf = book => {
  const rated = book.views.filter(v => v.rating > 0);
  return rated.length ? rated.reduce((n, v) => n + v.rating, 0) / rated.length / 2 : null;
};
const lastDate = book => book.views.reduce((d, v) => (v.date > d ? v.date : d), '');

/**
 * Books to recommend from: the best-rated first (recent ones winning ties). With fewer than three
 * loved films, the most recently watched fill in with a low weight.
 * books: [{ id, title, views: [{ date, rating }] }] (one per film). Returns [{ book, weight }].
 */
export function pickSeeds(books, max = MAX_SEEDS){
  const scored = books.map(b => ({ book: b, s: scoreOf(b), d: lastDate(b) }));
  const loved = scored.filter(x => x.s !== null && x.s >= LOVED)
    .sort((a, b) => b.s - a.s || b.d.localeCompare(a.d)).slice(0, max)
    .map(x => ({ book: x.book, weight: .4 + (x.s - LOVED) / (10 - LOVED) * .6 }));   // 7 → 0.4, 10 → 1
  if(loved.length >= 3) return loved;
  const taken = new Set(loved.map(x => x.book.id));
  const recent = scored.filter(x => !taken.has(x.book.id) && (x.s === null || x.s >= 5))
    .sort((a, b) => b.d.localeCompare(a.d)).slice(0, Math.max(0, 5 - loved.length))
    .map(x => ({ book: x.book, weight: .25 }));
  return [...loved, ...recent];
}

/** How much a candidate's own reception counts: a lift for well-rated films, a damping for the very popular. */
export function qualityFactor(m){
  let q = 1;
  if(m.voteCount >= 50 && typeof m.voteAverage === 'number') q *= Math.min(1.15, Math.max(.55, .75 + (m.voteAverage - 6) / 8));
  /* Hardly anyone has seen it yet: too early to tell, so it waits behind the established ones. */
  if(typeof m.voteCount === 'number') q *= m.voteCount < 50 ? .55 : m.voteCount < 300 ? .85 : 1;
  if(m.popularity) q /= 1 + Math.log10(1 + m.popularity) / 6;
  return q;
}

/**
 * Combine the seeds' lists. lists: [{ seed: { book, weight }, recs: [movie] }], exclude: Set of ids.
 * Returns [{ movie, score, because: [titles of the seeds that led here, strongest first] }].
 */
export function combine(lists, exclude, limit = 20){
  const out = new Map();
  for(const { seed, recs } of lists){
    recs.forEach((m, k) => {
      if(exclude.has(m.id)) return;
      const part = seed.weight * (1 - k / (recs.length + 5));
      const c = out.get(m.id) || { movie: m, raw: 0, from: [] };
      c.raw += part;
      c.from.push({ title: seed.book.title, part });
      out.set(m.id, c);
    });
  }
  return [...out.values()]
    .map(c => ({
      movie: c.movie,
      /* Each extra favourite pointing here counts a bit more than the sum alone. */
      score: c.raw * (1 + (c.from.length - 1) * .15) * qualityFactor(c.movie),
      because: c.from.sort((a, b) => b.part - a.part).map(f => f.title),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/**
 * Without a live catalog: films of the local catalogue that share people, genres, language and era
 * with the seed, most in common first.
 */
export function localSimilar(seed, pool, n = 10){
  const set = a => new Set((a || []).map(x => (typeof x === 'string' ? x : x.name)));
  const dirs = set(seed.directors), cast = set(seed.cast), genres = set(seed.genres);
  return pool.filter(m => m.id !== seed.id).map(m => {
    let s = 0;
    (m.directors || []).forEach(d => { if(dirs.has(d)) s += 3; });
    (m.cast || []).forEach(a => { if(cast.has(a)) s += 1; });
    (m.genres || []).forEach(g => { if(genres.has(g.name || g)) s += 1; });
    if(m.originalLanguage && m.originalLanguage === seed.originalLanguage) s += .5;
    if(m.year && seed.year && Math.abs(m.year - seed.year) <= 10) s += .5;
    return { m, s };
  }).filter(x => x.s >= 1).sort((a, b) => b.s - a.s).slice(0, n).map(x => x.m);
}
