/**
 * Year summary as a story: full-screen cards, one finding each, in the library's look.
 *
 * Every card is laid out on a fixed 1080×1920 canvas and scaled to the screen, so the picture a
 * user downloads (stats/story-export.js) is exactly what they saw. Cards without data are skipped.
 */
import { ICON } from '../ui/icons.js';
import { films, room, state, ui } from '../core/state.js';
import { esc } from '../core/util.js';
import { fmtDate, fmtNumber, intlLocale, t } from '../i18n/index.js';
import { posterHTML } from '../shelf/poster.js';
import { spineHTML } from '../shelf/spine.js';
import { toast } from '../ui/toast.js';
import { enrichBooks } from './enrich.js';
import { cardToBlob } from './story-export.js';
import { yearSummary } from './summary.js';
import { whereLabel } from '../ui/context.js';
import { monthName, openStatsList, weekdayName } from './view.js';

const CARD_MS = 8000;              // auto-advance
const W = 1080, H = 1920;

/* ---------- Formatting helpers ---------- */

const storyNum = (n, d = 1) => fmtNumber(n, { maximumFractionDigits: d });
const monthShort = m => new Date(Date.UTC(2020, m, 15)).toLocaleDateString(intlLocale(), { month: 'narrow', timeZone: 'UTC' });
const displayName = type => { try{ return new Intl.DisplayNames([intlLocale()], { type }); }catch(e){ return { of: x => x }; } };
const S = (key, p) => esc(t('story.' + key, p));
const bookOf = ref => ref && films.find(f => f.uid === ref.uid);

/** Count-up number: shows the final value (also in exports) and animates from zero on screen. */
const countUp = (n, d = 0) => `<span class="yc-num" data-n="${n}" data-d="${d}" data-f="${storyNum(n, d)}">${storyNum(n, d)}</span>`;

/** A poster in a frame; size: 'xl' | 'lg' | 'md' | 'sm'. */
function cardPoster(ref, size = 'lg', delay = 1){
  const f = bookOf(ref);
  if(!f) return '';
  return `<div class="yc-poster ${size} ap" style="--d:${delay}">${posterHTML(f, undefined, size === 'sm' ? 'w342' : 'w780')}</div>`;
}

/** Real spines from the shelf, standing in a row (k scales them). */
function cardSpines(refs, k = 2.2, delay = 1){
  const books = refs.map(bookOf).filter(Boolean);
  return `<div class="yc-spines" style="--k:${k}">${books.map((f, i) =>
    `<div class="yc-spine ap" style="--d:${delay + i * .12};--T:${f.T};--H:${f.H}">${spineHTML(f, k)}</div>`).join('')}</div>`;
}

function cardStars(score){
  let h = '';
  for(let i = 0; i < 10; i++){                       // the same 10-star scale as the rating input
    const fill = Math.max(0, Math.min(1, score - i));
    h += `<span class="yc-st"><span style="width:${fill * 100}%"></span></span>`;
  }
  return `<span class="yc-stars">${h}</span>`;
}

const filmLine = (ref, extra = '') => `<span class="fl"><b>${esc(ref.title)}</b>${ref.year ? ` <i>${ref.year}</i>` : ''}${extra}</span>`;

/* ---------- Cards ---------- */

/** Each card: (summary) => { accent, html } or null when there's nothing to show. */
const CARDS = [
  /* 1. Opening */
  s => ({
    key: 'intro',
    accent: s.shelf.colors[0],
    html: `<div class="yc-kicker ap" style="--d:0">${S('intro.kicker')}</div>
      <div class="yc-year ap" style="--d:.3">${s.year}</div>
      <p class="yc-lead ap" style="--d:.9">${S('intro.lead', { n: s.totals.films })}</p>
      ${cardSpines(topBooks(s, 14), 2.1, 1.3)}`,
  }),

  /* 2. The numbers */
  s => ({
    key: 'totals',
    html: `<div class="yc-kicker ap" style="--d:0">${S('totals.kicker')}</div>
      <div class="yc-big ap" style="--d:.2">${countUp(s.totals.viewings)}</div>
      <p class="yc-lead ap" style="--d:.5">${S('totals.viewings')}</p>
      <div class="yc-facts">
        <div class="ap" style="--d:.9"><b>${countUp(s.totals.films)}</b><span>${S('totals.films')}</span></div>
        <div class="ap" style="--d:1.1"><b>${countUp(s.totals.hours, 0)}</b><span>${S('totals.hours')}</span></div>
        <div class="ap" style="--d:1.3"><b>${countUp(s.shelf.lengthCm)}</b><span>${S('totals.cm')}</span></div>
      </div>
      <p class="yc-note ap" style="--d:1.7">${S('totals.days', { n: storyNum(s.totals.days) })}</p>`,
  }),

  /* 3. Months */
  s => s.calendar.busiestMonth && s.totals.viewings > 2 ? {
    key: 'months',
    html: `<div class="yc-kicker ap" style="--d:0">${S('months.kicker')}</div>
      <h2 class="yc-h ap" style="--d:.2">${S('months.title', { month: monthName(s.calendar.busiestMonth.month) })}</h2>
      <p class="yc-lead ap" style="--d:.5">${S('months.lead', { n: s.calendar.busiestMonth.count })}</p>
      <div class="yc-bars">${s.calendar.months.map((n, i) => {
        const max = Math.max(...s.calendar.months) || 1;
        return `<div class="bar${i === s.calendar.busiestMonth.month ? ' hi' : ''}"><i class="grow" style="--h:${Math.max(.03, n / max)};--d:${.8 + i * .06}"></i><b>${n || ''}</b><span>${esc(monthShort(i))}</span></div>`;
      }).join('')}</div>`,
  } : null,

  /* 4. Rhythm */
  s => s.calendar.favoriteWeekday && s.totals.viewings > 2 ? {
    key: 'rhythm',
    html: `<div class="yc-kicker ap" style="--d:0">${S('rhythm.kicker')}</div>
      <h2 class="yc-h ap" style="--d:.2">${S('rhythm.title', { day: weekdayName(s.calendar.favoriteWeekday.day) })}</h2>
      <div class="yc-list">
        ${s.calendar.longestStreak ? `<div class="yc-row ap" style="--d:.8"><b>${countUp(s.calendar.longestStreak.days)}</b><span>${S('rhythm.streak', { from: fmtDate(s.calendar.longestStreak.from, { day: 'numeric', month: 'long' }), to: fmtDate(s.calendar.longestStreak.to, { day: 'numeric', month: 'long' }) })}</span></div>` : ''}
        <div class="yc-row ap" style="--d:1"><b>${countUp(s.calendar.activeDays)}</b><span>${S('rhythm.active')}</span></div>
        ${s.calendar.longestGap ? `<div class="yc-row ap" style="--d:1.2"><b>${countUp(s.calendar.longestGap.days)}</b><span>${S('rhythm.gap')}</span></div>` : ''}
        ${s.calendar.busiestDay ? `<div class="yc-row ap" style="--d:1.4"><b>${countUp(s.calendar.busiestDay.count)}</b><span>${S('rhythm.busiest', { date: fmtDate(s.calendar.busiestDay.date, { day: 'numeric', month: 'long' }) })}</span></div>` : ''}
      </div>`,
  } : null,

  /* 5. First and last */
  s => s.calendar.first && s.calendar.last && s.calendar.first.uid !== s.calendar.last.uid ? {
    key: 'firstlast',
    accent: s.calendar.first.color,
    html: `<div class="yc-kicker ap" style="--d:0">${S('firstlast.kicker')}</div>
      <div class="yc-pair">
        <div>${cardPoster(s.calendar.first, 'md', .3)}<p class="cap ap" style="--d:.6">${S('firstlast.first')}<br>${filmLine(s.calendar.first)}<small>${esc(fmtDate(s.calendar.first.date, { day: 'numeric', month: 'long' }))}</small></p></div>
        <div>${cardPoster(s.calendar.last, 'md', .9)}<p class="cap ap" style="--d:1.2">${S(isCurrentYear(s) ? 'firstlast.latest' : 'firstlast.last')}<br>${filmLine(s.calendar.last)}<small>${esc(fmtDate(s.calendar.last.date, { day: 'numeric', month: 'long' }))}</small></p></div>
      </div>`,
  } : null,

  /* 6. Most watched */
  s => s.mostWatched[0] ? {
    key: 'mostwatched',
    accent: s.mostWatched[0].color,
    html: `<div class="yc-kicker ap" style="--d:0">${S('mostwatched.kicker')}</div>
      ${cardPoster(s.mostWatched[0], 'xl', .2)}
      <h2 class="yc-h ap" style="--d:.7">${esc(s.mostWatched[0].title)}</h2>
      <p class="yc-lead ap" style="--d:.9">${S('mostwatched.lead', { n: s.mostWatched[0].viewings })}</p>`,
  } : null,

  /* 7. The film of the year */
  s => s.ratings.highest[0] ? {
    key: 'top',
    accent: s.ratings.highest[0].color,
    html: `<div class="yc-kicker ap" style="--d:0">${S('top.kicker')}</div>
      ${cardPoster(s.ratings.highest[0], 'xl', .2)}
      <h2 class="yc-h ap" style="--d:.7">${esc(s.ratings.highest[0].title)}</h2>
      <div class="yc-score ap" style="--d:.9">${cardStars(s.ratings.highest[0].score)}<b>${storyNum(s.ratings.highest[0].score)}</b></div>
      ${s.ratings.highest.length > 1 ? `<ol class="yc-rank ap" start="2" style="--d:1.3">${s.ratings.highest.slice(1, 5).map(f => `<li>${filmLine(f, ` <em>${storyNum(f.score)}</em>`)}</li>`).join('')}</ol>` : ''}`,
  } : null,

  /* 8. How you rate */
  s => s.ratings.average !== null && s.ratings.rated > 2 ? {
    key: 'ratings',
    html: `<div class="yc-kicker ap" style="--d:0">${S('ratings.kicker')}</div>
      <div class="yc-big ap" style="--d:.2">★ ${countUp(s.ratings.average, 1)}</div>
      <p class="yc-lead ap" style="--d:.5">${S(s.ratings.average >= 7.5 ? 'ratings.generous' : s.ratings.average >= 6 ? 'ratings.balanced' : 'ratings.tough')}</p>
      <div class="yc-bars ten">${histogram(s).map((n, i, a) => {
        const max = Math.max(...a) || 1;
        return `<div class="bar"><i class="grow" style="--h:${Math.max(.03, n / max)};--d:${.8 + i * .07}"></i><b>${n || ''}</b><span>${i + 1}</span></div>`;
      }).join('')}</div>
      <p class="yc-note ap" style="--d:1.8">${S('ratings.favorites', { n: s.ratings.favorites.length })}</p>`,
  } : null,

  /* 9. Least liked */
  s => s.ratings.lowest[0] && s.ratings.rated > 3 && s.ratings.lowest[0].uid !== (s.ratings.highest[0] || {}).uid ? {
    key: 'lowest',
    accent: s.ratings.lowest[0].color,
    html: `<div class="yc-kicker ap" style="--d:0">${S('lowest.kicker')}</div>
      ${cardPoster(s.ratings.lowest[0], 'lg', .2)}
      <h2 class="yc-h ap" style="--d:.7">${esc(s.ratings.lowest[0].title)}</h2>
      <div class="yc-score ap" style="--d:.9">${cardStars(s.ratings.lowest[0].score)}<b>${storyNum(s.ratings.lowest[0].score)}</b></div>
      <p class="yc-note ap" style="--d:1.2">${S('lowest.note')}</p>`,
  } : null,

  /* 10. You vs everyone */
  s => s.crowd.lovedMore[0] || s.crowd.lovedLess[0] ? {
    key: 'crowd',
    html: `<div class="yc-kicker ap" style="--d:0">${S('crowd.kicker')}</div>
      <div class="yc-pair">
        ${s.crowd.lovedMore[0] ? `<div>${cardPoster(s.crowd.lovedMore[0], 'md', .3)}<p class="cap ap" style="--d:.6">${S('crowd.more')}<br>${filmLine(s.crowd.lovedMore[0])}<small>${S('crowd.vs', { you: storyNum(s.crowd.lovedMore[0].score), them: storyNum(s.crowd.lovedMore[0].tmdbRating) })}</small></p></div>` : ''}
        ${s.crowd.lovedLess[0] ? `<div>${cardPoster(s.crowd.lovedLess[0], 'md', .9)}<p class="cap ap" style="--d:1.2">${S('crowd.less')}<br>${filmLine(s.crowd.lovedLess[0])}<small>${S('crowd.vs', { you: storyNum(s.crowd.lovedLess[0].score), them: storyNum(s.crowd.lovedLess[0].tmdbRating) })}</small></p></div>` : ''}
      </div>
      ${s.crowd.agreement !== null ? `<p class="yc-note ap" style="--d:1.6">${S(s.crowd.agreement <= .8 ? 'crowd.agree' : s.crowd.agreement <= 1.6 ? 'crowd.own' : 'crowd.rebel', { n: storyNum(s.crowd.agreement) })}</p>` : ''}`,
  } : null,

  /* 11. Genres */
  s => s.genres.top.length ? {
    key: 'genres',
    html: `<div class="yc-kicker ap" style="--d:0">${S('genres.kicker')}</div>
      <h2 class="yc-h ap" style="--d:.2">${esc(s.genres.top[0].name)}</h2>
      <div class="yc-hbars">${s.genres.top.map((g, i) => `<div class="hb ap" style="--d:${.6 + i * .15}"><span>${esc(g.name)}</span><i class="grow-x" style="--w:${g.count / s.genres.top[0].count};--d:${.8 + i * .15}"></i><b>${g.count}</b></div>`).join('')}</div>
      ${s.genres.bestRated[0] ? `<p class="yc-note ap" style="--d:1.8">${S('genres.best', { name: s.genres.bestRated[0].name, score: storyNum(s.genres.bestRated[0].avgScore) })}</p>` : ''}`,
  } : null,

  /* 12. Directors */
  s => s.directors.top[0] || s.directors.bestRated[0] ? {
    key: 'directors',
    html: `<div class="yc-kicker ap" style="--d:0">${S('directors.kicker')}</div>
      <h2 class="yc-h ap" style="--d:.2">${esc((s.directors.top[0] || s.directors.bestRated[0]).name)}</h2>
      <p class="yc-lead ap" style="--d:.5">${S('directors.lead', { n: (s.directors.top[0] || s.directors.bestRated[0]).count })}</p>
      ${cardSpines((s.directors.top[0] || s.directors.bestRated[0]).films, 2.6, .8)}
      <div class="yc-list">
        ${s.directors.bestRated[0] ? `<div class="yc-row ap" style="--d:1.4"><b>★ ${storyNum(s.directors.bestRated[0].avgScore)}</b><span>${S('directors.best', { name: s.directors.bestRated[0].name })}</span></div>` : ''}
        ${s.directors.discovered.length ? `<div class="yc-row ap" style="--d:1.6"><b>${countUp(s.directors.discovered.length)}</b><span>${S('directors.discovered')}</span></div>` : ''}
      </div>`,
  } : null,

  /* 13. Actors */
  s => s.actors.top[0] ? {
    key: 'actors',
    html: `<div class="yc-kicker ap" style="--d:0">${S('actors.kicker')}</div>
      <ol class="yc-people">${s.actors.top.slice(0, 5).map((a, i) => `<li class="ap" style="--d:${.3 + i * .2}"><b>${esc(a.name)}</b><span>${S('actors.films', { n: a.count })}</span></li>`).join('')}</ol>
      ${s.actors.bestRated[0] ? `<p class="yc-note ap" style="--d:1.6">${S('actors.best', { name: s.actors.bestRated[0].name, score: storyNum(s.actors.bestRated[0].avgScore) })}</p>` : ''}`,
  } : null,

  /* 14. Around the world */
  s => s.languages.count > 1 || s.countries.count > 1 ? {
    key: 'world',
    html: `<div class="yc-kicker ap" style="--d:0">${S('world.kicker')}</div>
      <div class="yc-facts two">
        <div class="ap" style="--d:.3"><b>${countUp(s.languages.count)}</b><span>${S('world.languages')}</span></div>
        <div class="ap" style="--d:.5"><b>${countUp(s.countries.count)}</b><span>${S('world.countries')}</span></div>
      </div>
      <div class="yc-tags">${s.countries.top.map((c, i) => `<span class="ap" style="--d:${.9 + i * .12}">${esc(displayName('region').of(c.code) || c.code)}</span>`).join('')}
        ${s.languages.top.map((l, i) => `<span class="ap lang" style="--d:${1.4 + i * .12}">${esc(displayName('language').of(l.code) || l.code)}</span>`).join('')}</div>
      ${s.languages.nonEnglishShare ? `<p class="yc-note ap" style="--d:2">${S('world.nonEnglish', { n: storyNum(s.languages.nonEnglishShare, 0) })}</p>` : ''}`,
  } : null,

  /* Where you watched (only when filled in for a few viewings) */
  s => s.context.filledWhere >= 3 ? {
    key: 'where',
    html: `<div class="yc-kicker ap" style="--d:0">${S('where.kicker')}</div>
      ${s.context.cinema ? `<div class="yc-big ap" style="--d:.2">${countUp(s.context.cinema)}</div>
        <p class="yc-lead ap" style="--d:.5">${S('where.cinema')}</p>`
      : `<h2 class="yc-h ap" style="--d:.2">${esc(whereLabel(s.context.where[0].key))}</h2>`}
      <div class="yc-hbars">${s.context.where.slice(0, 5).map((w, i) => `<div class="hb ap" style="--d:${.8 + i * .15}"><span>${esc(whereLabel(w.key))}</span><i class="grow-x" style="--w:${w.count / s.context.where[0].count};--d:${1 + i * .15}"></i><b>${w.count}</b></div>`).join('')}</div>`,
  } : null,

  /* Film companions */
  s => s.context.with.length ? {
    key: 'with',
    html: `<div class="yc-kicker ap" style="--d:0">${S('with.kicker')}</div>
      <ol class="yc-people">${s.context.with.slice(0, 5).map((g, i) => `<li class="ap" style="--d:${.3 + i * .2}"><b>${esc(g.name)}</b><span>${S('with.films', { n: g.count })}</span></li>`).join('')}</ol>
      <p class="yc-note ap" style="--d:1.6">${S('with.note', { together: s.context.together, total: s.totals.viewings })}</p>`,
  } : null,

  /* 15. Your words */
  s => s.notes.longest ? {
    key: 'notes',
    accent: s.notes.longest.color,
    html: `<div class="yc-kicker ap" style="--d:0">${S('notes.kicker')}</div>
      <div class="yc-big ap" style="--d:.2">${countUp(s.notes.words)}</div>
      <p class="yc-lead ap" style="--d:.5">${S('notes.words', { n: s.notes.count })}</p>
      <blockquote class="yc-quote ap" style="--d:1">${esc(clipText(s.notes.longest.note, 420))}</blockquote>
      <p class="yc-note ap" style="--d:1.4">— ${filmLine(s.notes.longest)}</p>`,
  } : null,

  /* 16. Eras */
  s => s.films.oldest && s.films.newest && s.films.oldest.year !== s.films.newest.year ? {
    key: 'eras',
    html: `<div class="yc-kicker ap" style="--d:0">${S('eras.kicker')}</div>
      <h2 class="yc-h ap" style="--d:.2">${S('eras.title', { from: s.films.oldest.year, to: s.films.newest.year })}</h2>
      <div class="yc-pair">
        <div>${cardPoster(s.films.oldest, 'sm', .5)}<p class="cap ap" style="--d:.8">${S('eras.oldest')}<br>${filmLine(s.films.oldest)}</p></div>
        <div>${cardPoster(s.films.newest, 'sm', .9)}<p class="cap ap" style="--d:1.2">${S('eras.newest')}<br>${filmLine(s.films.newest)}</p></div>
      </div>
      ${s.films.averageAge !== null ? `<p class="yc-note ap" style="--d:1.6">${S('eras.age', { n: storyNum(s.films.averageAge) })}${s.films.longest ? ` · ${S('eras.longest', { title: s.films.longest.title, n: s.films.longest.runtime })}` : ''}</p>` : ''}`,
  } : null,

  /* 17. Compared with last year */
  s => s.previous && s.previous.viewings ? {
    key: 'previous',
    html: `<div class="yc-kicker ap" style="--d:0">${S('previous.kicker', { year: s.previous.year })}</div>
      <div class="yc-cmp">
        ${cmpRow(S('previous.viewings'), s.previous.viewings, s.totals.viewings, .3)}
        ${cmpRow(S('previous.hours'), Math.round(s.previous.minutes / 60), Math.round(s.totals.minutes / 60), .6)}
        ${s.previous.average !== null && s.ratings.average !== null ? cmpRow(S('previous.average'), s.previous.average, s.ratings.average, .9, 1) : ''}
      </div>
      <p class="yc-note ap" style="--d:1.4">${S(s.totals.viewings >= s.previous.viewings ? 'previous.more' : 'previous.less')}</p>`,
  } : null,

  /* 18. The summary card */
  s => ({
    key: 'outro',
    accent: (s.ratings.highest[0] || {}).color,
    html: `<div class="yc-kicker ap" style="--d:0">${S('outro.kicker')}</div>
      <div class="yc-year small ap" style="--d:.1">${s.year}</div>
      <div class="yc-outro">
        ${s.ratings.highest[0] ? cardPoster(s.ratings.highest[0], 'md', .3) : ''}
        <ol class="yc-rank ap" style="--d:.6">${(s.ratings.highest.length ? s.ratings.highest : topBooks(s, 5)).slice(0, 5).map(f => `<li>${filmLine(f)}</li>`).join('')}</ol>
      </div>
      <div class="yc-grid ap" style="--d:1">
        <div><b>${storyNum(s.totals.viewings, 0)}</b><span>${S('outro.viewings')}</span></div>
        <div><b>${storyNum(s.totals.hours, 0)}</b><span>${S('outro.hours')}</span></div>
        <div><b>${s.ratings.average === null ? '—' : storyNum(s.ratings.average)}</b><span>${S('outro.average')}</span></div>
        <div><b>${s.genres.top[0] ? esc(s.genres.top[0].name) : '—'}</b><span>${S('outro.genre')}</span></div>
      </div>`,
  }),
];

/* ---------- Card helpers ---------- */

const isCurrentYear = s => s.year === new Date().getFullYear();
const clipText = (text, max) => (text.length > max ? text.slice(0, max).replace(/\s+\S*$/, '') + '…' : text);

/** Rated viewings per whole star (1–10). */
function histogram(s){
  const h = Array.from({ length: 10 }, () => 0);
  s.ratings.distribution.forEach(d => { h[Math.min(9, Math.max(0, Math.ceil(d.score) - 1))] += d.count; });
  return h;
}

/** Books to show as a row of spines: the best rated first, then the rest in watch order. */
function topBooks(s, n){
  const seen = new Set(), out = [];
  [...s.ratings.highest, ...films.filter(f => !f.deleted && f.place && f.place.year === s.year && !f.test).map(f => ({ uid: f.uid, title: f.title, year: f.year }))]
    .forEach(r => { if(!seen.has(r.uid) && out.length < n){ seen.add(r.uid); out.push(r); } });
  return out;
}

function cmpRow(label, before, after, delay, dec = 0){
  const up = after > before, same = after === before;
  return `<div class="cmp ap" style="--d:${delay}"><span>${label}</span><b>${storyNum(before, dec)}</b><i class="${same ? '' : up ? 'up' : 'down'}">${same ? '=' : up ? '↗' : '↘'}</i><b class="now">${storyNum(after, dec)}</b></div>`;
}

/* ---------- Player ---------- */

let story = null;

export async function openStory(year = room.year){
  if(ui.carry || state.open || state.busy || ui.modal || story) return;
  const root = document.createElement('div');
  root.className = 'story';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', t('story.aria', { year }));
  root.innerHTML = `<div class="story-load">${S('preparing')}</div>`;
  document.body.appendChild(root);
  ui.modal = { bg: root, prevFocus: document.activeElement };    // other shortcuts stay quiet meanwhile

  const books = films.filter(f => !f.deleted && f.place && f.place.year === year && !f.test);
  await enrichBooks(books, (done, total) => { const l = root.querySelector('.story-load'); if(l) l.textContent = t('story.fetching', { done, total }); });
  if(!root.isConnected) return;
  const s = yearSummary(films, year);
  if(!s.totals.viewings){ closeStory(); toast(t('summary.empty')); return; }
  const cards = CARDS.map(c => c(s)).filter(Boolean);

  root.innerHTML = `
    <div class="story-progress">${cards.map(() => '<span><i></i></span>').join('')}</div>
    <button class="story-x" aria-label="${esc(t('common.close'))}">${ICON.close}</button>
    <div class="story-stage"><div class="story-frame">${cards.map((c, i) =>
      `<section class="yc yc-${c.key}" data-i="${i}" style="--accent:${c.accent || '#8a6a3c'}" aria-hidden="true">
        <div class="yc-bg"></div><div class="yc-in">${c.html}</div>
        <div class="yc-foot">${esc(t('app.title'))} · ${year}</div></section>`).join('')}</div>
      <button class="story-nav prev" aria-label="${esc(t('story.prev'))}"></button>
      <button class="story-nav next" aria-label="${esc(t('story.next'))}"></button></div>
    <div class="story-bar">
      <button class="btn quiet" data-act="pause">${S('pause')}</button>
      <button class="btn quiet" data-act="save">${S('download')}</button>
      <button class="btn quiet" data-act="all">${S('allStats')}</button>
    </div>`;

  story = { root, cards, i: -1, timer: 0, started: 0, left: CARD_MS, paused: false, year };
  storyFit();
  addEventListener('resize', storyFit);
  addEventListener('keydown', storyKey, true);
  root.querySelector('.story-x').onclick = closeStory;
  root.querySelector('.story-nav.prev').onclick = () => storyGo(story.i - 1);
  root.querySelector('.story-nav.next').onclick = () => storyGo(story.i + 1);
  root.querySelector('[data-act=pause]').onclick = togglePause;
  root.querySelector('[data-act=save]').onclick = saveCard;
  root.querySelector('[data-act=all]').onclick = () => { closeStory(); openStatsList(year); };
  /* Holding the pointer on a card pauses it, like stories on a phone. */
  const stage = root.querySelector('.story-stage');
  stage.addEventListener('pointerdown', () => { if(!story.paused) storyHold(true); });
  addEventListener('pointerup', storyRelease);
  root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 350 });
  storyGo(0);
}

function storyRelease(){ if(story && story.held) storyHold(false); }

function storyHold(on){
  story.held = on;
  if(on) storyStop(); else if(!story.paused) storyStart();
  story.root.classList.toggle('held', on);
}

function storyFit(){
  if(!story) return;
  const frame = story.root.querySelector('.story-frame');
  /* Short screens (a phone on its side): the buttons go beside the card instead of under it. */
  const short = innerHeight < 560;
  const k = Math.min((innerHeight - (short ? 40 : 120)) / H, (innerWidth - (short ? 260 : 24)) / W);
  frame.style.transform = `scale(${k})`;
  story.root.querySelector('.story-stage').style.cssText = `width:${W * k}px;height:${H * k}px`;
  const prog = story.root.querySelector('.story-progress');
  prog.style.width = `${W * k}px`;
  prog.style.left = short ? story.root.querySelector('.story-stage').getBoundingClientRect().left + 'px' : '';
}

function storyGo(i){
  const p = story;
  if(!p) return;
  if(i < 0) i = 0;
  if(i >= p.cards.length){ closeStory(); return; }
  const secs = p.root.querySelectorAll('.yc');
  secs.forEach((el, k) => {
    el.classList.toggle('on', k === i);
    el.setAttribute('aria-hidden', k !== i);
  });
  p.i = i;
  const card = secs[i];
  card.classList.remove('play'); void card.offsetWidth; card.classList.add('play');   // restart the entrance animations
  if(!state.reduced) runCounters(card);
  p.root.querySelectorAll('.story-progress span').forEach((el, k) => {
    el.classList.toggle('done', k < i);
    el.classList.toggle('now', k === i);
    el.querySelector('i').style.animation = 'none';
  });
  p.left = CARD_MS;
  storyStop();
  if(!p.paused && !p.held) storyStart();
}

function storyStart(){
  const p = story, bar = p.root.querySelector('.story-progress span.now i');
  p.started = performance.now();
  if(bar){
    bar.style.animation = 'none'; void bar.offsetWidth;
    bar.style.animation = `storyFill ${CARD_MS}ms linear forwards`;
    bar.style.animationDelay = `-${CARD_MS - p.left}ms`;
  }
  p.timer = setTimeout(() => storyGo(p.i + 1), p.left);
}

function storyStop(){
  const p = story;
  if(!p || !p.timer) return;
  clearTimeout(p.timer);
  p.timer = 0;
  p.left = Math.max(0, p.left - (performance.now() - p.started));
  const bar = p.root.querySelector('.story-progress span.now i');
  if(bar) bar.style.animationPlayState = 'paused';
}

function togglePause(){
  const p = story;
  p.paused = !p.paused;
  p.root.querySelector('[data-act=pause]').textContent = t(p.paused ? 'story.play' : 'story.pause');
  if(p.paused) storyStop(); else storyStart();
}

function storyKey(e){
  if(!story) return;
  const keys = { ArrowRight: 1, ArrowLeft: -1 };
  if(e.key in keys){ e.preventDefault(); e.stopPropagation(); storyGo(story.i + keys[e.key]); }
  else if(e.key === ' '){ e.preventDefault(); e.stopPropagation(); togglePause(); }
  else if(e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); closeStory(); }
}

function closeStory(){
  const p = story;
  if(!p && ui.modal && ui.modal.bg.classList.contains('story')){ ui.modal.bg.remove(); ui.modal = null; return; }
  if(!p) return;
  storyStop();
  removeEventListener('resize', storyFit);
  removeEventListener('keydown', storyKey, true);
  removeEventListener('pointerup', storyRelease);
  story = null;
  const prev = ui.modal && ui.modal.prevFocus;
  ui.modal = null;
  p.root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250 }).finished.then(() => p.root.remove());
  if(prev && prev.focus) prev.focus({ preventScroll: true });
}

/** Animate numbers from zero (the final value is already in place for exports and reduced motion). */
function runCounters(card){
  card.querySelectorAll('.yc-num').forEach(el => {
    const to = +el.dataset.n, d = +el.dataset.d, start = performance.now(), delay = 250, dur = 1100;
    const step = now => {
      const k = Math.min(1, Math.max(0, (now - start - delay) / dur)), e = 1 - Math.pow(1 - k, 3);
      el.textContent = storyNum(to * e, d);
      if(k < 1 && el.isConnected) requestAnimationFrame(step);
    };
    el.textContent = storyNum(0, d);
    requestAnimationFrame(step);
  });
}

async function saveCard(){
  const p = story;
  const wasPaused = p.paused;
  if(!wasPaused) togglePause();
  const card = p.root.querySelectorAll('.yc')[p.i];
  toast(t('story.saving'), null, 30000);
  try{
    const blob = await cardToBlob(card, W, H);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${t('app.fileName')}-${p.year}-${String(p.i + 1).padStart(2, '0')}.png`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast(t('story.saved'));
  }catch(e){
    console.error(e);
    toast(t('story.saveFailed'));
  }
  if(!wasPaused && story) togglePause();
}
