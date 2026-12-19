/**
 * Recommendations, the pure part (no browser APIs; unit-tested in Node).
 *
 * The films you loved ("seeds") each bring TMDB's list of films people also liked. A film that
 * turns up for several of your favourites, high in their lists, and for the ones you rated highest,
 * comes first. Well-rated films get a small lift and very popular ones a small damping, so the list
 * isn't just this year's blockbusters.
 */

const LOVED = 7;          // a seed: your average score at least this (0–10)
/* Lists of different favourites rarely share films when there are few of them: with 6 seeds almost
   nothing is recommended twice, with 24 most of the top suggestions are. Each seed's list is cached
   for a week, so the extra seeds cost requests only the first time. */
const MAX_SEEDS = 24;
/** How much more a film counts for each further favourite that leads to it. */
const AGREEMENT_BONUS = .35;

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
 * Returns [{ movie, score, because: [titles of the seeds that led here, strongest first], seeds: [their books] }].
 */
export function combine(lists, exclude, limit = 20){
  const out = new Map();
  for(const { seed, recs } of lists){
    recs.forEach((m, k) => {
      if(exclude.has(m.id)) return;
      const part = seed.weight * (1 - k / (recs.length + 5));
      const c = out.get(m.id) || { movie: m, raw: 0, from: [] };
      c.raw += part;
      c.from.push({ title: seed.book.title, part, book: seed.book });
      out.set(m.id, c);
    });
  }
  const ranked = [...out.values()]
    .map(c => ({
      movie: c.movie,
      /* Each extra favourite pointing here counts more than the sum alone: "you loved X and Y". */
      score: c.raw * (1 + (c.from.length - 1) * AGREEMENT_BONUS) * qualityFactor(c.movie),
      because: c.from.sort((a, b) => b.part - a.part).map(f => f.title),
      seeds: c.from.map(f => f.book),
    }))
    .sort((a, b) => b.score - a.score);
  return spread(ranked, limit);
}

/** Each earlier suggestion that a favourite already led to makes its next one count this much less. */
const REPEAT_PENALTY = .8;

/**
 * Pick the top `limit` so that one favourite (or one pair) does not fill the list: a suggestion's score
 * shrinks for every suggestion already picked because of the same films.
 */
function spread(ranked, limit){
  const used = new Map(), picked = [], pool = ranked.slice(0, limit * 4);
  const adjusted = r => r.score * Math.pow(REPEAT_PENALTY, r.because.reduce((n, t) => n + (used.get(t) || 0), 0) / r.because.length);
  while(picked.length < limit && pool.length){
    let best = 0;
    for(let i = 1; i < pool.length; i++) if(adjusted(pool[i]) > adjusted(pool[best])) best = i;
    const [r] = pool.splice(best, 1);
    picked.push(r);
    r.because.forEach(t => used.set(t, (used.get(t) || 0) + 1));
  }
  return picked;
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
