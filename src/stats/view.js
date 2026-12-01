/**
 * All statistics of a year as a plain list ("All statistics" from the year summary story).
 */
import { films, room, state, ui } from '../core/state.js';
import { esc } from '../core/util.js';
import { whereLabel } from '../ui/context.js';
import { fmtDate, fmtNumber, intlLocale, t } from '../i18n/index.js';
import { modalHead, openModal } from '../ui/modal.js';
import { enrichBooks } from './enrich.js';
import { yearSummary } from './summary.js';

export const monthName = m => new Date(Date.UTC(2020, m, 15)).toLocaleDateString(intlLocale(), { month: 'long', timeZone: 'UTC' });
export const weekdayName = d => new Date(Date.UTC(2024, 0, 1 + d)).toLocaleDateString(intlLocale(), { weekday: 'long', timeZone: 'UTC' });   // 2024-01-01 is a Monday
const names = type => { try{ return new Intl.DisplayNames([intlLocale()], { type }); }catch(e){ return { of: x => x }; } };
const num = n => (n === null || n === undefined ? '—' : fmtNumber(n, { maximumFractionDigits: 1 }));
const film = f => (f ? `${esc(f.title)}${f.year ? ` <small>(${f.year})</small>` : ''}` : '—');
const list = (items, fmt) => (items && items.length ? `<ol>${items.map(x => `<li>${fmt(x)}</li>`).join('')}</ol>` : '<p class="none">—</p>');
const row = (label, value) => `<div class="st-row"><dt>${esc(label)}</dt><dd>${value}</dd></div>`;
const section = (title, body) => `<section class="st-sec"><h3>${esc(title)}</h3><dl>${body}</dl></section>`;

export async function openStatsList(year = room.year){
  if(ui.carry || state.open || state.busy) return;
  if(ui.modal) return;
  const m = openModal(`${modalHead(t('summary.title', { year }))}<div class="m-body summary"><p class="empty" id="stProgress">${esc(t('summary.preparing'))}</p></div>`, { wide: true });
  const body = m.querySelector('.m-body');
  const books = films.filter(f => !f.deleted && f.place && f.place.year === year && !f.test);
  const { failed } = await enrichBooks(books, (done, total) => {
    const p = m.querySelector('#stProgress');
    if(p) p.textContent = t('summary.fetching', { done, total });
  });
  if(!m.isConnected) return;
  const S = yearSummary(films, year);
  if(!S.totals.viewings){ body.innerHTML = `<p class="empty">${esc(t('summary.empty'))}</p>`; return; }
  const lang = names('language'), region = names('region');
  const T = k => t('summary.' + k);
  const people = g => `${esc(g.name)} · ${t('summary.nFilms', { n: g.count })}${g.avgScore !== null && g.avgScore !== undefined ? ` · ★ ${num(g.avgScore)}` : ''}`;

  body.innerHTML = `
    ${S.coverage.genres < S.coverage.of || failed ? `<p class="note-s">${esc(t('summary.partial', { have: S.coverage.genres, of: S.coverage.of }))}</p>` : ''}
    ${section(T('sec.totals'), [
      row(T('viewings'), num(S.totals.viewings)),
      row(T('films'), num(S.totals.films)),
      row(T('rewatches'), num(S.totals.rewatches)),
      row(T('newFilms'), num(S.totals.newFilms)),
      row(T('returning'), list(S.totals.returning, film)),
      row(T('time'), esc(t('summary.timeValue', { hours: num(S.totals.hours), days: num(S.totals.days) }))),
      row(T('shelf'), esc(t('summary.cm', { n: S.shelf.lengthCm }))),
    ].join(''))}
    ${section(T('sec.calendar'), [
      row(T('busiestMonth'), S.calendar.busiestMonth ? `${esc(monthName(S.calendar.busiestMonth.month))} · ${num(S.calendar.busiestMonth.count)}` : '—'),
      row(T('quietestMonth'), S.calendar.quietestMonth ? `${esc(monthName(S.calendar.quietestMonth.month))} · ${num(S.calendar.quietestMonth.count)}` : '—'),
      row(T('months'), S.calendar.months.map((n, i) => `${esc(monthName(i).slice(0, 3))} ${n}`).join(' · ')),
      row(T('favoriteWeekday'), S.calendar.favoriteWeekday ? `${esc(weekdayName(S.calendar.favoriteWeekday.day))} · ${num(S.calendar.favoriteWeekday.count)}` : '—'),
      row(T('activeDays'), num(S.calendar.activeDays)),
      row(T('streak'), S.calendar.longestStreak ? esc(t('summary.streakValue', { n: S.calendar.longestStreak.days, from: fmtDate(S.calendar.longestStreak.from), to: fmtDate(S.calendar.longestStreak.to) })) : '—'),
      row(T('gap'), S.calendar.longestGap ? esc(t('summary.gapValue', { n: S.calendar.longestGap.days, from: fmtDate(S.calendar.longestGap.from), to: fmtDate(S.calendar.longestGap.to) })) : '—'),
      row(T('busiestDay'), S.calendar.busiestDay ? `${esc(fmtDate(S.calendar.busiestDay.date))} · ${S.calendar.busiestDay.films.map(film).join(', ')}` : '—'),
      row(T('first'), S.calendar.first ? `${film(S.calendar.first)} · ${esc(fmtDate(S.calendar.first.date))}` : '—'),
      row(T('last'), S.calendar.last ? `${film(S.calendar.last)} · ${esc(fmtDate(S.calendar.last.date))}` : '—'),
      row(T('bestMonth'), S.calendar.bestMonth ? `${esc(monthName(S.calendar.bestMonth.month))} · ★ ${num(S.calendar.bestMonth.avgScore)}` : '—'),
    ].join(''))}
    ${section(T('sec.ratings'), [
      row(T('average'), S.ratings.average === null ? '—' : `★ ${num(S.ratings.average)}`),
      row(T('rated'), esc(t('summary.ratedValue', { rated: S.ratings.rated, unrated: S.ratings.unrated }))),
      row(T('highest'), list(S.ratings.highest, f => `${film(f)} · ★ ${num(f.score)}`)),
      row(T('lowest'), list(S.ratings.lowest, f => `${film(f)} · ★ ${num(f.score)}`)),
      row(T('favorites'), list(S.ratings.favorites, film)),
      row(T('perfect'), list(S.ratings.perfect, film)),
      row(T('distribution'), S.ratings.distribution.filter(d => d.count).map(d => `${num(d.score)}: ${d.count}`).join(' · ') || '—'),
      row(T('mostWatched'), list(S.mostWatched, f => `${film(f)} · ${esc(t('summary.times', { n: f.viewings }))}`)),
    ].join(''))}
    ${section(T('sec.crowd'), [
      row(T('crowdAverage'), S.crowd.averageTmdb === null ? '—' : num(S.crowd.averageTmdb)),
      row(T('crowdHighest'), list(S.crowd.highestRated, f => `${film(f)} · TMDB ${num(f.tmdbRating)}`)),
      row(T('crowdLowest'), list(S.crowd.lowestRated, f => `${film(f)} · TMDB ${num(f.tmdbRating)}`)),
      row(T('lovedMore'), list(S.crowd.lovedMore, f => `${film(f)} · ${esc(t('summary.vs', { you: num(f.score), them: num(f.tmdbRating) }))}`)),
      row(T('lovedLess'), list(S.crowd.lovedLess, f => `${film(f)} · ${esc(t('summary.vs', { you: num(f.score), them: num(f.tmdbRating) }))}`)),
      row(T('agreement'), S.crowd.agreement === null ? '—' : esc(t('summary.agreementValue', { n: num(S.crowd.agreement) }))),
    ].join(''))}
    ${section(T('sec.notes'), [
      row(T('noteCount'), num(S.notes.count)),
      row(T('noteWords'), esc(t('summary.wordsValue', { n: num(S.notes.words), avg: num(S.notes.averageWords) }))),
      row(T('longestNote'), S.notes.longest ? `${film(S.notes.longest)}<blockquote>${esc(S.notes.longest.note)}</blockquote>` : '—'),
    ].join(''))}
    ${section(T('sec.films'), [
      row(T('longest'), S.films.longest ? `${film(S.films.longest)} · ${esc(t('summary.minutes', { n: S.films.longest.runtime }))}` : '—'),
      row(T('shortest'), S.films.shortest ? `${film(S.films.shortest)} · ${esc(t('summary.minutes', { n: S.films.shortest.runtime }))}` : '—'),
      row(T('averageRuntime'), S.films.averageRuntime ? esc(t('summary.minutes', { n: S.films.averageRuntime })) : '—'),
      row(T('oldest'), film(S.films.oldest)),
      row(T('newest'), film(S.films.newest)),
      row(T('thisYears'), list(S.films.thisYearsReleases, film)),
      row(T('averageAge'), S.films.averageAge === null ? '—' : esc(t('summary.yearsValue', { n: num(S.films.averageAge) }))),
      row(T('decades'), S.films.decades.map(d => esc(t('summary.decadeValue', { decade: d.decade, n: d.count }))).join(' · ') || '—'),
    ].join(''))}
    ${section(T('sec.world'), [
      row(T('genres'), list(S.genres.top, people)),
      row(T('bestGenres'), list(S.genres.bestRated, people)),
      row(T('worstGenres'), list(S.genres.worstRated, people)),
      row(T('languages'), list(S.languages.top, x => `${esc(lang.of(x.code) || x.code)} · ${x.count}`)),
      row(T('nonEnglish'), S.languages.nonEnglishShare === null ? '—' : `%${num(S.languages.nonEnglishShare)}`),
      row(T('countries'), list(S.countries.top, x => `${esc(region.of(x.code) || x.code)} · ${x.count}`)),
    ].join(''))}
    ${section(T('sec.people'), [
      row(T('topDirectors'), list(S.directors.top, people)),
      row(T('bestDirectors'), list(S.directors.bestRated, people)),
      row(T('discovered'), S.directors.discovered.length ? esc(S.directors.discovered.join(', ')) : '—'),
      row(T('topActors'), list(S.actors.top, people)),
      row(T('bestActors'), list(S.actors.bestRated, people)),
    ].join(''))}
    ${S.context.filledWhere || S.context.filledWith ? section(T('sec.context'), [
      row(T('where'), list(S.context.where, x => `${esc(whereLabel(x.key))} · ${x.count}`)),
      row(T('with'), list(S.context.with, people)),
    ].join('')) : ''}
    ${S.previous ? section(t('summary.sec.previous', { year: S.previous.year }), [
      row(T('viewings'), `${num(S.previous.viewings)} → ${num(S.totals.viewings)}`),
      row(T('average'), `${num(S.previous.average)} → ${num(S.ratings.average)}`),
      row(T('time'), `${num(Math.round(S.previous.minutes / 60))} → ${num(Math.round(S.totals.minutes / 60))} ${esc(t('summary.hoursShort'))}`),
    ].join('')) : ''}`;
}

