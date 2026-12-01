/**
 * What there is to know about a film, shared by the shelf book's panel and the film view (films on
 * the watchlist or suggested): year · runtime · genres, director, cast, TMDB rating and the plot.
 */
import { esc } from '../core/util.js';
import { fmtNumber, t } from '../i18n/index.js';

/** "2019 · 132 dk · Dram, Gerilim" */
export function metaLine(f){
  return [f.year, f.runtime ? t('facts.minutes', { n: f.runtime }) : '', (f.genres || []).slice(0, 3).map(g => g.name || g).join(', ')]
    .filter(Boolean).join(' · ');
}

/** Director, cast, TMDB rating and plot; empty parts are left out. */
export function factsHTML(f, { castMax = 6 } = {}){
  const rows = [];
  if((f.directors || []).length) rows.push([t((f.directors.length > 1 ? 'facts.directors' : 'facts.director')), f.directors.join(', ')]);
  if((f.cast || []).length) rows.push([t('facts.cast'), f.cast.slice(0, castMax).join(', ')]);
  if(typeof f.tmdbRating === 'number' && f.tmdbRating > 0) rows.push([t('facts.tmdb'), `★ ${fmtNumber(f.tmdbRating, { maximumFractionDigits: 1 })}${f.tmdbVotes ? ` <span class="f-votes">· ${esc(t('facts.votes', { n: fmtNumber(f.tmdbVotes) }))}</span>` : ''}`, true]);
  return `${rows.length ? `<dl class="facts">${rows.map(([k, v, html]) => `<dt>${esc(k)}</dt><dd>${html ? v : esc(v)}</dd>`).join('')}</dl>` : ''}
    ${f.overview ? `<p class="ov">${esc(f.overview)}</p>` : ''}`;
}

/** The plot is clamped to a few lines; a click on it shows the rest. */
export function bindOverview(root){
  const ov = root.querySelector('.ov');
  if(!ov) return;
  requestAnimationFrame(() => {
    if(ov.scrollHeight > ov.clientHeight + 2){
      ov.classList.add('more');
      ov.title = t('facts.readMore');
      ov.addEventListener('click', () => { ov.classList.remove('more'); ov.classList.add('open'); ov.title = ''; }, { once: true });
    }
  });
}
