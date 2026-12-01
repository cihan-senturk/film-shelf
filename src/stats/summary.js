/**
 * Year summary ("wrapped"): every statistic is computed here from the books, with no DOM and no
 * app state, so it can be tested on its own (tests/summary.test.mjs).
 *
 *   yearSummary(allBooks, year) → Summary (see the return value at the end)
 *
 * Conventions
 *  - A "viewing" is one entry in a book's `views` (rewatches in the same year are several viewings).
 *  - Ratings are stored 0–20 (half stars); everything returned here is on the 0–10 scale.
 *  - Films are returned as small references: { uid, id, title, originalTitle, year, color, ... }.
 *  - Rankings of people, genres, etc. count films (books), not viewings, unless named otherwise.
 *  - "Best rated" lists need at least MIN_FILMS films so a single great film doesn't win everything.
 */

export const MIN_FILMS = 2;
const TOP = 5;
/* A shelf is 1000 units = 400 design px; a real shelf of that width is about 90 cm. */
const CM_PER_PX = 90 / 400;

/** Which title the user sees on the spine (same rule as library/books.js, kept here dependency-free). */
export function titleOf(f){
  if(f.spineName === 'original') return f.originalTitle;
  if(f.spineName === 'english') return f.englishTitle || f.originalTitle;
  return f.title;
}

const toScore = r => r / 2;
const round1 = x => Math.round(x * 10) / 10;
const avg = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const dayNumber = iso => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5);
const weekday = iso => (new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))).getUTCDay() + 6) % 7; // Monday = 0
const words = s => (s.trim() ? s.trim().split(/\s+/).length : 0);

function ref(f, extra = {}){
  return { uid: f.uid, id: f.id, title: titleOf(f), originalTitle: f.originalTitle, year: f.year || null, color: f.color, ...extra };
}

/** The user's own score for a book: the average of its rated viewings (0–10), or null. */
function myScore(f){
  const rs = f.views.map(v => v.rating || 0).filter(r => r > 0);
  return rs.length ? toScore(avg(rs)) : null;
}

/** Count items per key, remembering which films each key came from. */
function tally(books, keysOf){
  const map = new Map();
  for(const f of books){
    for(const key of new Set(keysOf(f).filter(Boolean))){
      if(!map.has(key)) map.set(key, { key, films: [] });
      map.get(key).films.push(f);
    }
  }
  return [...map.values()];
}

/** Ranking by number of films (ties: more viewings, then higher average score). */
function topByCount(groups, min = 1){
  return groups
    .map(g => ({ name: g.key, count: g.films.length, views: g.films.reduce((n, f) => n + f.views.length, 0),
                 avgScore: avg(g.films.map(myScore).filter(s => s !== null)), films: g.films.map(f => ref(f)) }))
    .filter(g => g.count >= min)
    .sort((a, b) => b.count - a.count || b.views - a.views || (b.avgScore || 0) - (a.avgScore || 0))
    .slice(0, TOP)
    .map(g => ({ ...g, avgScore: g.avgScore === null ? null : round1(g.avgScore) }));
}

/** Ranking by the user's average score, among keys with at least MIN_FILMS rated films. */
function topByScore(groups, dir = 1){
  return groups
    .map(g => {
      const scored = g.films.filter(f => myScore(f) !== null);
      return { name: g.key, count: scored.length, avgScore: avg(scored.map(myScore)), films: scored.map(f => ref(f, { score: round1(myScore(f)) })) };
    })
    .filter(g => g.count >= MIN_FILMS)
    .sort((a, b) => dir * (b.avgScore - a.avgScore) || b.count - a.count)
    .slice(0, TOP)
    .map(g => ({ ...g, avgScore: round1(g.avgScore) }));
}

/** Quietest month between the first viewing and the end of the year (or this month, for the current year). */
function quietest(months, views, year, today){
  if(!views.length) return null;
  const from = +views[0].v.date.slice(5, 7) - 1;
  const to = +today.slice(0, 4) === year ? +today.slice(5, 7) - 1 : 11;
  let best = null;
  for(let i = from; i <= Math.max(from, to); i++) if(best === null || months[i] < months[best]) best = i;
  return { month: best, count: months[best] };
}

/** options.today (YYYY-MM-DD) is only for tests; it limits the quietest month to months that have happened. */
export function yearSummary(allBooks, year, options = {}){
  const today = options.today || new Date().toISOString().slice(0, 10);
  const live = allBooks.filter(f => !f.deleted && f.place && !f.test);
  const books = live.filter(f => f.place.year === year);
  const earlier = live.filter(f => f.place.year < year);
  const views = books.flatMap(f => f.views.map(v => ({ f, v }))).sort((a, b) => a.v.date.localeCompare(b.v.date));

  /* ---------- Totals ---------- */
  const minutes = views.reduce((n, x) => n + (x.f.runtime || 0), 0);
  const seenBefore = new Set(earlier.map(f => f.id));
  const totals = {
    viewings: views.length,
    films: books.length,
    rewatches: views.length - books.length,                       // extra viewings within the year
    returning: books.filter(f => seenBefore.has(f.id)).map(f => ref(f)),   // also watched in an earlier year
    newFilms: books.filter(f => !seenBefore.has(f.id)).length,
    minutes,
    hours: round1(minutes / 60),
    days: round1(minutes / 1440),
    missingRuntime: books.filter(f => !f.runtime).length,
  };

  /* ---------- Calendar ---------- */
  const months = Array.from({ length: 12 }, () => 0), weekdays = Array.from({ length: 7 }, () => 0);
  const monthScores = Array.from({ length: 12 }, () => []);
  const perDay = new Map();
  for(const { f, v } of views){
    const mo = +v.date.slice(5, 7) - 1;
    months[mo]++;
    weekdays[weekday(v.date)]++;
    if(v.rating) monthScores[mo].push(toScore(v.rating));
    if(!perDay.has(v.date)) perDay.set(v.date, []);
    perDay.get(v.date).push(f);
  }
  const maxIdx = arr => arr.reduce((best, x, i) => (x > arr[best] ? i : best), 0);
  const days = [...perDay.keys()].sort();
  let streak = { days: 0, from: null, to: null };
  for(let i = 0, run = 1; i < days.length; i++){
    run = i && dayNumber(days[i]) - dayNumber(days[i - 1]) === 1 ? run + 1 : 1;
    if(run > streak.days) streak = { days: run, from: days[i - run + 1], to: days[i] };
  }
  let gap = { days: 0, from: null, to: null };
  for(let i = 1; i < days.length; i++){
    const d = dayNumber(days[i]) - dayNumber(days[i - 1]);
    if(d > gap.days) gap = { days: d, from: days[i - 1], to: days[i] };
  }
  const busiest = [...perDay.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0];
  const bestMonth = monthScores.map((s, i) => ({ month: i, avg: s.length >= MIN_FILMS ? avg(s) : null, count: s.length }))
    .filter(x => x.avg !== null).sort((a, b) => b.avg - a.avg)[0];
  const calendar = {
    months,
    busiestMonth: views.length ? { month: maxIdx(months), count: Math.max(...months) } : null,
    quietestMonth: quietest(months, views, year, today),
    weekdays,
    favoriteWeekday: views.length ? { day: maxIdx(weekdays), count: Math.max(...weekdays) } : null,
    activeDays: days.length,
    longestStreak: streak.days > 1 ? streak : null,
    longestGap: gap.days > 1 ? gap : null,
    busiestDay: busiest && busiest[1].length > 1 ? { date: busiest[0], count: busiest[1].length, films: busiest[1].map(f => ref(f)) } : null,
    first: views.length ? ref(views[0].f, { date: views[0].v.date }) : null,
    last: views.length ? ref(views[views.length - 1].f, { date: views[views.length - 1].v.date }) : null,
    bestMonth: bestMonth ? { month: bestMonth.month, avgScore: round1(bestMonth.avg), count: bestMonth.count } : null,
  };

  /* ---------- Your ratings ---------- */
  const rated = views.filter(x => x.v.rating > 0);
  const scoredBooks = books.filter(f => myScore(f) !== null);
  const byScore = scoredBooks.map(f => ref(f, { score: round1(myScore(f)) }));
  const distribution = Array.from({ length: 21 }, () => 0);   // index = stored rating 0–20
  rated.forEach(x => distribution[x.v.rating]++);
  const ratings = {
    average: rated.length ? round1(avg(rated.map(x => toScore(x.v.rating)))) : null,
    rated: rated.length,
    unrated: views.length - rated.length,
    distribution: distribution.map((count, r) => ({ score: toScore(r), count })).filter(x => x.score > 0),
    highest: [...byScore].sort((a, b) => b.score - a.score).slice(0, TOP),
    lowest: [...byScore].sort((a, b) => a.score - b.score).slice(0, TOP),
    favorites: books.filter(f => f.views.some(v => (v.rating || 0) >= 18)).map(f => ref(f)),
    perfect: books.filter(f => f.views.some(v => v.rating === 20)).map(f => ref(f)),
  };

  /* ---------- Most watched ---------- */
  const mostWatched = books.filter(f => f.views.length > 1)
    .sort((a, b) => b.views.length - a.views.length)
    .slice(0, TOP).map(f => ref(f, { viewings: f.views.length }));

  /* ---------- You vs. everyone (TMDB rating) ---------- */
  const withCrowd = books.filter(f => typeof f.tmdbRating === 'number' && f.tmdbRating > 0 && (f.tmdbVotes || 0) >= 20);
  const crowdRefs = withCrowd.map(f => ref(f, { tmdbRating: f.tmdbRating, score: myScore(f) === null ? null : round1(myScore(f)) }));
  const diffs = crowdRefs.filter(x => x.score !== null).map(x => ({ ...x, diff: round1(x.score - x.tmdbRating) }));
  const crowd = {
    highestRated: [...crowdRefs].sort((a, b) => b.tmdbRating - a.tmdbRating).slice(0, TOP),
    lowestRated: [...crowdRefs].sort((a, b) => a.tmdbRating - b.tmdbRating).slice(0, TOP),
    averageTmdb: withCrowd.length ? round1(avg(withCrowd.map(f => f.tmdbRating))) : null,
    lovedMore: diffs.filter(x => x.diff >= 1).sort((a, b) => b.diff - a.diff).slice(0, TOP),   // you liked it more than everyone
    lovedLess: diffs.filter(x => x.diff <= -1).sort((a, b) => a.diff - b.diff).slice(0, TOP),  // everyone liked it more
    agreement: diffs.length ? round1(avg(diffs.map(x => Math.abs(x.diff)))) : null,          // average distance to the crowd
  };

  /* ---------- Notes ---------- */
  const noted = views.filter(x => (x.v.note || '').trim());
  const longest = [...noted].sort((a, b) => b.v.note.trim().length - a.v.note.trim().length)[0];
  const notes = {
    count: noted.length,
    words: noted.reduce((n, x) => n + words(x.v.note), 0),
    averageWords: noted.length ? Math.round(noted.reduce((n, x) => n + words(x.v.note), 0) / noted.length) : null,
    longest: longest ? ref(longest.f, { note: longest.v.note.trim(), words: words(longest.v.note), date: longest.v.date }) : null,
  };

  /* ---------- Runtime and release years ---------- */
  const timed = books.filter(f => f.runtime);
  const dated = books.filter(f => f.year);
  const decades = new Map();
  dated.forEach(f => { const d = Math.floor(f.year / 10) * 10; decades.set(d, (decades.get(d) || 0) + 1); });
  const films = {
    longest: timed.length ? ref(timed.reduce((a, b) => (b.runtime > a.runtime ? b : a)), {}) : null,
    shortest: timed.length ? ref(timed.reduce((a, b) => (b.runtime < a.runtime ? b : a)), {}) : null,
    averageRuntime: timed.length ? Math.round(avg(timed.map(f => f.runtime))) : null,
    oldest: dated.length ? ref(dated.reduce((a, b) => (b.year < a.year ? b : a))) : null,
    newest: dated.length ? ref(dated.reduce((a, b) => (b.year > a.year ? b : a))) : null,
    thisYearsReleases: dated.filter(f => f.year === year).map(f => ref(f)),
    averageAge: dated.length ? round1(avg(dated.map(f => year - f.year))) : null,
    decades: [...decades.entries()].map(([decade, count]) => ({ decade, count })).sort((a, b) => b.count - a.count),
  };
  if(films.longest) films.longest.runtime = timed.reduce((a, b) => (b.runtime > a.runtime ? b : a)).runtime;
  if(films.shortest) films.shortest.runtime = timed.reduce((a, b) => (b.runtime < a.runtime ? b : a)).runtime;

  /* ---------- Languages, countries, genres, people ---------- */
  const langGroups = tally(books, f => [f.originalLanguage]);
  const languages = {
    top: topByCount(langGroups).map(({ name, count }) => ({ code: name, count })),
    count: langGroups.length,
    nonEnglishShare: books.length ? round1(books.filter(f => f.originalLanguage && f.originalLanguage !== 'en').length / books.length * 100) : null,
  };
  const countryGroups = tally(books, f => f.countries || []);
  const countries = { top: topByCount(countryGroups).map(({ name, count }) => ({ code: name, count })), count: countryGroups.length };

  const genreGroups = tally(books, f => (f.genres || []).map(g => g.name));
  const genres = { top: topByCount(genreGroups), bestRated: topByScore(genreGroups), worstRated: topByScore(genreGroups, -1), count: genreGroups.length };

  const actorGroups = tally(books, f => f.cast || []);
  const actors = { top: topByCount(actorGroups, 2), bestRated: topByScore(actorGroups) };

  const directorGroups = tally(books, f => f.directors || []);
  const earlierDirectors = new Set(earlier.flatMap(f => f.directors || []));
  const directors = {
    top: topByCount(directorGroups, 2),
    bestRated: topByScore(directorGroups),
    discovered: directorGroups.filter(g => !earlierDirectors.has(g.key)).map(g => g.key),
  };

  /* ---------- Where and with whom (optional; only viewings where it was filled in) ---------- */
  const placed = views.filter(x => x.v.where), shared = views.filter(x => x.v.with && x.v.with.length);
  const whereCount = new Map(), withCount = new Map();
  placed.forEach(x => whereCount.set(x.v.where, (whereCount.get(x.v.where) || 0) + 1));
  shared.forEach(x => x.v.with.forEach(n => {
    const g = withCount.get(n) || { name: n, count: 0, films: [] };
    g.count++; g.films.push(ref(x.f, { date: x.v.date }));
    withCount.set(n, g);
  }));
  const context = {
    where: [...whereCount.entries()].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count),
    cinema: whereCount.get('cinema') || 0,
    filledWhere: placed.length,
    with: [...withCount.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, TOP),
    together: shared.length,
    alone: views.length - shared.length,
    filledWith: shared.length,
  };

  /* ---------- Compared with last year ---------- */
  const prevBooks = live.filter(f => f.place.year === year - 1);
  const prevViews = prevBooks.flatMap(f => f.views);
  const prevRated = prevViews.filter(v => v.rating > 0);
  const previous = prevBooks.length ? {
    year: year - 1,
    viewings: prevViews.length,
    films: prevBooks.length,
    average: prevRated.length ? round1(avg(prevRated.map(v => toScore(v.rating)))) : null,
    minutes: prevViews.length ? prevBooks.reduce((n, f) => n + (f.runtime || 0) * f.views.length, 0) : 0,
  } : null;

  /* ---------- The shelf itself ---------- */
  const shelf = {
    lengthCm: Math.round(books.reduce((n, f) => n + (f.T || 0), 0) * CM_PER_PX),
    colors: books.map(f => f.color).filter(Boolean),
    templates: tally(books, f => [f.template]).map(g => ({ template: g.key, count: g.films.length })).sort((a, b) => b.count - a.count),
  };

  /* Which statistics could be computed: books added before the richer TMDB details have none of these. */
  const coverage = {
    genres: books.filter(f => (f.genres || []).length).length,
    directors: books.filter(f => (f.directors || []).length).length,
    tmdbRating: withCrowd.length,
    of: books.length,
  };

  return { year, totals, calendar, ratings, mostWatched, crowd, notes, films, languages, countries, genres, actors, directors, context, previous, shelf, coverage };
}
