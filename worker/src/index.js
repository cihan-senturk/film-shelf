/**
 * Film Shelf API — a small Cloudflare Worker in front of TMDB.
 *
 * Why it exists: the TMDB access token must never reach the browser. The app calls this Worker;
 * the Worker adds the token, calls TMDB and returns a compact, normalized response.
 *
 * Endpoints (GET only):
 *   /v1/search?q=<text>&lang=<tr-TR|en-US>[&year=<yyyy>]
 *                                              → { results: [SearchResult] }   (year: release year filter)
 *   /v1/movie/<id>?lang=<tr-TR|en-US>          → Movie (titles, year, runtime, cast, directors, genres,
 *                                                 countries, TMDB rating, IMDb id, posters, trailer)
 *   /v1/movie/<id>/watch?region=<TR>           → where to watch in that country (streaming, rent, buy);
 *                                                 data from JustWatch via TMDB
 *   /v1/find/imdb/<tt…>                        → { id } the TMDB film with that IMDb id ({ id: null }: none)
 *   /v1/movie/<id>/recommendations?lang=…      → { results: [SearchResult + voteAverage, voteCount] }
 *                                                 films people who liked this one also liked (TMDB),
 *                                                 or similar films when TMDB has no recommendations
 *   /v1/health                                 → { ok, tmdb: 'ok' | 'missing_token' | 'bad_token' | 'unreachable' }
 *                                                 (open in a browser to check the setup; needs no Origin)
 *
 * Configuration (Cloudflare dashboard → Worker → Settings → Variables and Secrets):
 *   TMDB_TOKEN       secret  TMDB "API Read Access Token" (v4 bearer token)
 *   ALLOWED_ORIGINS  text    comma-separated origins allowed to call the API,
 *                            e.g. "https://name.github.io,http://localhost:8000"
 *   RATE_LIMITER     binding (optional) Workers rate limiting binding; limits requests per client IP
 *
 * Responses are cached at the edge (search: 1 hour, movie details: 7 days) so repeated lookups
 * don't reach TMDB. Poster images are not proxied: the app loads them from image.tmdb.org directly.
 */

const TMDB = 'https://api.themoviedb.org/3';
const LANGS = new Set(['tr-TR', 'en-US']);
const SEARCH_TTL = 60 * 60;            // seconds
const MOVIE_TTL = 7 * 24 * 60 * 60;
const WATCH_TTL = 12 * 60 * 60;        // streaming catalogues change often
/* Part of every cache key: raising it makes a new deploy ignore responses cached by older versions
   (which may lack fields that were added since). */
const CACHE_VERSION = 'v3';
const UPSTREAM_TIMEOUT_MS = 8000;
const MAX_QUERY = 100;
const MAX_RESULTS = 12;
const MAX_POSTERS = 8;
const MAX_CAST = 8;

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin');
    const cors = corsHeaders(origin, env);

    if (request.method === 'OPTIONS') {
      return cors ? new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Max-Age': '86400' } })
                  : new Response(null, { status: 403 });
    }
    if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405, cors);
    const url = new URL(request.url);
    if (url.pathname === '/v1/health') return health(request, env, ctx, cors);
    /* Only the app's own origins may call the API from a browser. (Origin can be forged outside a
       browser; the rate limiter and edge cache are what protect the TMDB quota from scripts.) */
    if (!cors) return json({ error: 'origin_not_allowed' }, 403);

    if (env.RATE_LIMITER) {
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      const { success } = await env.RATE_LIMITER.limit({ key: ip });
      if (!success) return json({ error: 'rate_limited' }, 429, { ...cors, 'Retry-After': '60' });
    }

    try {

      const lang = url.searchParams.get('lang') || 'tr-TR';
      if (!LANGS.has(lang)) return json({ error: 'bad_lang' }, 400, cors);

      if (url.pathname === '/v1/search') {
        const q = (url.searchParams.get('q') || '').trim();
        if (!q || q.length > MAX_QUERY) return json({ error: 'bad_query' }, 400, cors);
        const year = url.searchParams.get('year') || '';
        if (year && !/^(18|19|20)\d\d$/.test(year)) return json({ error: 'bad_year' }, 400, cors);
        return await cached(request, ctx, `search:${lang}:${year}:${q.toLowerCase()}`, SEARCH_TTL, cors,
          () => search(env, q, lang, year));
      }

      const imdb = url.pathname.match(/^\/v1\/find\/imdb\/(tt\d{5,10})$/);
      if (imdb) {
        return await cached(request, ctx, `imdb:${imdb[1]}`, MOVIE_TTL, cors, () => findImdb(env, imdb[1]));
      }

      const rec = url.pathname.match(/^\/v1\/movie\/(\d{1,9})\/recommendations$/);
      if (rec) {
        return await cached(request, ctx, `recs:${lang}:${rec[1]}`, MOVIE_TTL, cors,
          () => recommendations(env, rec[1], lang));
      }

      const w = url.pathname.match(/^\/v1\/movie\/(\d{1,9})\/watch$/);
      if (w) {
        const region = (url.searchParams.get('region') || 'TR').toUpperCase();
        if (!/^[A-Z]{2}$/.test(region)) return json({ error: 'bad_region' }, 400, cors);
        return await cached(request, ctx, `watch:${region}:${w[1]}`, WATCH_TTL, cors,
          () => watch(env, w[1], region));
      }

      const m = url.pathname.match(/^\/v1\/movie\/(\d{1,9})$/);
      if (m) {
        return await cached(request, ctx, `movie:${lang}:${m[1]}`, MOVIE_TTL, cors,
          () => movie(env, m[1], lang));
      }

      return json({ error: 'not_found' }, 404, cors);
    } catch (e) {
      if (e instanceof UpstreamError) return json({ error: e.code }, e.status, cors);
      console.error(e);
      return json({ error: 'internal' }, 500, cors);
    }
  },
};

/* ---------- TMDB calls ---------- */

class UpstreamError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}

async function tmdb(env, path, params) {
  if (!env.TMDB_TOKEN) throw new UpstreamError('not_configured', 500);
  const url = new URL(TMDB + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  let res;
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${env.TMDB_TOKEN}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    throw new UpstreamError('upstream_unreachable', 502);
  }
  if (res.status === 404) throw new UpstreamError('not_found', 404);
  if (res.status === 401) throw new UpstreamError('not_configured', 500);
  if (res.status === 429) throw new UpstreamError('upstream_busy', 503);
  if (!res.ok) throw new UpstreamError('upstream_error', 502);
  return res.json();
}

const yearOf = date => (date && /^\d{4}/.test(date) ? +date.slice(0, 4) : null);

const MAX_RECS = 20;

/** The TMDB film for an IMDb id (films only: series and episodes are not shelf material). */
async function findImdb(env, imdbId) {
  const d = await tmdb(env, `/find/${imdbId}`, { external_source: 'imdb_id' });
  const m = (d.movie_results || [])[0];
  return { id: m ? m.id : null };     // "none" is an answer too: cached, so a re-import doesn't ask again
}

/** A compact film for lists (search, recommendations). */
const listItem = r => ({
  id: r.id,
  title: r.title || r.original_title || '',
  originalTitle: r.original_title || r.title || '',
  originalLanguage: r.original_language || null,
  year: yearOf(r.release_date),
  posterPath: r.poster_path || null,
  popularity: Math.round((r.popularity || 0) * 10) / 10,
});

/** TMDB's "recommendations" (from what people watch together); "similar" (by keywords and genres) when there are none. */
async function recommendations(env, id, lang) {
  let data = await tmdb(env, `/movie/${id}/recommendations`, { language: lang, page: '1' });
  let source = 'recommendations';
  if (!(data.results || []).length) {
    data = await tmdb(env, `/movie/${id}/similar`, { language: lang, page: '1' });
    source = 'similar';
  }
  return {
    source,
    results: (data.results || []).filter(r => !r.adult).slice(0, MAX_RECS).map(r => ({
      ...listItem(r),
      voteAverage: typeof r.vote_average === 'number' ? Math.round(r.vote_average * 10) / 10 : null,
      voteCount: r.vote_count || 0,
    })),
  };
}

async function search(env, q, lang, year) {
  const params = { query: q, language: lang, include_adult: 'false', page: '1' };
  if (year) params.year = year;
  const data = await tmdb(env, '/search/movie', params);
  return { results: (data.results || []).slice(0, MAX_RESULTS).map(listItem) };
}

async function movie(env, id, lang) {
  const d = await tmdb(env, `/movie/${id}`, {
    language: lang, append_to_response: 'credits,external_ids,translations,videos',
    include_video_language: `${lang.slice(0, 2)},en,null`,
  });
  /* Posters in the film's own language, the app's language, English and text-free ones.
     (TMDB accepts at most five image languages per request.) */
  const ui = lang.slice(0, 2), langs = [...new Set([d.original_language, ui, 'en', 'null'].filter(Boolean))];
  const images = await tmdb(env, `/movie/${id}/images`, { include_image_language: langs.join(',') });
  return {
    id: d.id,
    title: d.title || d.original_title || '',
    originalTitle: d.original_title || d.title || '',
    originalLanguage: d.original_language || null,
    englishTitle: englishTitle(d),
    overview: overview(d),
    year: yearOf(d.release_date),
    runtime: d.runtime || null,
    cast: ((d.credits && d.credits.cast) || []).slice(0, MAX_CAST).map(c => c.name),
    directors: ((d.credits && d.credits.crew) || []).filter(c => c.job === 'Director').map(c => c.name),
    genres: (d.genres || []).map(g => ({ id: g.id, name: g.name })),
    countries: (d.production_countries || []).map(c => c.iso_3166_1),
    tmdbRating: typeof d.vote_average === 'number' ? Math.round(d.vote_average * 10) / 10 : null,
    tmdbVotes: d.vote_count || 0,
    imdbId: (d.external_ids && d.external_ids.imdb_id) || d.imdb_id || null,
    posters: pickPosters(images.posters || [], d.original_language, ui, d.poster_path),
    backdropPath: d.backdrop_path || null,
    trailer: pickTrailer((d.videos && d.videos.results) || [], lang.slice(0, 2)),
  };
}

/** The best YouTube trailer: official trailers first, in the app's language, then English; teasers last. */
export function pickTrailer(videos, uiLang) {
  const yt = videos.filter(v => v.site === 'YouTube' && v.key && (v.type === 'Trailer' || v.type === 'Teaser'));
  const score = v => (v.type === 'Trailer' ? 100 : 0) + (v.official ? 20 : 0)
    + (v.iso_639_1 === uiLang ? 10 : v.iso_639_1 === 'en' ? 5 : 0) + (v.size >= 1080 ? 2 : 0);
  const best = yt.sort((a, b) => score(b) - score(a) || String(b.published_at).localeCompare(String(a.published_at)))[0];
  return best ? { key: best.key, name: best.name || '', lang: best.iso_639_1 || null } : null;
}

/** Where to watch a film in one country. The link is TMDB's page for it (required attribution: JustWatch). */
async function watch(env, id, region) {
  const d = await tmdb(env, `/movie/${id}/watch/providers`, {});
  const r = (d.results || {})[region];
  const list = key => ((r && r[key]) || []).sort((a, b) => (a.display_priority || 0) - (b.display_priority || 0))
    .map(p => ({ id: p.provider_id, name: p.provider_name, logo: p.logo_path || null }));
  return { region, link: (r && r.link) || null, stream: list('flatrate'), free: [...list('free'), ...list('ads')], rent: list('rent'), buy: list('buy') };
}

/** The plot summary in the requested language, or in English when TMDB has no translation. */
export function overview(d) {
  if (d.overview && d.overview.trim()) return d.overview.trim();
  const list = (d.translations && d.translations.translations) || [];
  const en = list.find(t => t.iso_639_1 === 'en' && t.data && t.data.overview);
  return en ? en.data.overview.trim() : null;
}

/** The film's English title (US release preferred), for spines of films searched by their English name. */
export function englishTitle(d) {
  if (d.original_language === 'en') return d.original_title || null;
  const list = (d.translations && d.translations.translations) || [];
  const en = list.find(t => t.iso_639_1 === 'en' && t.iso_3166_1 === 'US' && t.data && t.data.title)
          || list.find(t => t.iso_639_1 === 'en' && t.data && t.data.title);
  return en ? en.data.title : null;
}

/**
 * Choose a handful of posters, best first per kind:
 *   original    – in the film's own language (what the spine colour defaults to)
 *   localized   – in the app's language (e.g. a Turkish release poster)
 *   alternative – anything else that is well rated
 */
export function pickPosters(list, originalLang, uiLang, mainPath) {
  const score = p => (p.vote_average || 0) * Math.log10(10 + (p.vote_count || 0));
  const byScore = (a, b) => score(b) - score(a);
  const kindOf = p => (p.iso_639_1 === originalLang ? 'original' : p.iso_639_1 === uiLang ? 'localized' : 'alternative');
  const out = [], seen = new Set();
  const add = (p, kind) => {
    if (!p || !p.file_path || seen.has(p.file_path) || out.length >= MAX_POSTERS) return;
    seen.add(p.file_path);
    out.push({ path: p.file_path, kind, lang: p.iso_639_1 || null });
  };
  const original = list.filter(p => p.iso_639_1 === originalLang).sort(byScore);
  const localized = uiLang === originalLang ? [] : list.filter(p => p.iso_639_1 === uiLang).sort(byScore);
  const rest = list.filter(p => p.iso_639_1 !== originalLang && p.iso_639_1 !== uiLang).sort(byScore);
  add(original[0] || (mainPath && { file_path: mainPath, iso_639_1: originalLang }), 'original');
  localized.slice(0, 2).forEach(p => add(p, 'localized'));
  original.slice(1, 3).forEach(p => add(p, 'original'));
  rest.forEach(p => add(p, kindOf(p)));
  /* Fill any remaining slots with the other posters in the film's or the app's language. */
  [...original.slice(3), ...localized.slice(2)].forEach(p => add(p, kindOf(p)));
  return out;
}

/**
 * Setup check: is the token present and accepted by TMDB? The answer is cached for 10 minutes
 * so the endpoint can't be used to burn through the TMDB quota.
 */
async function health(request, env, ctx, cors) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request('https://cache.film-shelf/health');
  const hit = cache ? await cache.match(key) : null;
  let status = hit ? (await hit.json()).tmdb : null;
  if (!status) {
    status = 'ok';
    if (!env.TMDB_TOKEN) status = 'missing_token';
    else {
      try { await tmdb(env, '/authentication', {}); }
      catch (e) { status = e.code === 'not_configured' ? 'bad_token' : 'unreachable'; }
    }
    if (cache && ctx && ctx.waitUntil) {
      ctx.waitUntil(cache.put(key, new Response(JSON.stringify({ tmdb: status }), { headers: { 'Cache-Control': 'public, max-age=600' } })));
    }
  }
  return json({ ok: status === 'ok', tmdb: status, origins: (env.ALLOWED_ORIGINS || '').split(',').filter(Boolean).length }, status === 'ok' ? 200 : 500, cors || {});
}

/* ---------- HTTP helpers ---------- */

function corsHeaders(origin, env) {
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return null;
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
}

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      ...extra,
    },
  });
}

/**
 * Serve from the edge cache, or compute, store and serve. The cache key is a synthetic URL so that
 * equivalent requests (case of the query, parameter order) share one entry. CORS headers are added
 * per request, never stored.
 */
async function cached(request, ctx, key, ttl, cors, compute) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(`https://cache.film-shelf/${CACHE_VERSION}/${encodeURIComponent(key)}`);
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return withHeaders(hit, { ...cors, 'X-Cache': 'HIT' });
  }
  const body = JSON.stringify(await compute());
  const res = new Response(body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': `public, max-age=${ttl}`,
    },
  });
  if (cache && ctx && ctx.waitUntil) ctx.waitUntil(cache.put(cacheKey, res.clone()));
  return withHeaders(res, { ...cors, 'X-Cache': 'MISS' });
}

function withHeaders(res, extra) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(extra)) out.headers.set(k, v);
  return out;
}
