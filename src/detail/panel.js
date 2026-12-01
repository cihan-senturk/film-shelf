/** The info panel next to the poster in the detail view. */
import { tmdbImage } from '../shelf/poster.js';
import { ICON } from '../ui/icons.js';
import { dur, state } from '../core/state.js';
import { esc, mk } from '../core/util.js';
import { deleteBook, openEditModal } from '../forms/edit.js';
import { fmtDate, fmtScore, t } from '../i18n/index.js';
import { otherName, shownName } from '../library/books.js';
import { STAR_PATH } from '../ui/rating.js';
import { getMovie, getWatch, isDemo, isLive } from '../data/catalog.js';
import { bindOverview, factsHTML, metaLine } from './facts.js';
import { scheduleSave } from '../db/store.js';
import { contextLine } from '../ui/context.js';
import { playTrailer, trailerOf } from './trailer.js';
import { alsoLikedHTML, fillAlsoLiked } from '../recs/recs-ui.js';

/** Ten stars, partially filled for half points. r is stored 0–20. */
function starsHTML(r){
  const v = r / 2;
  let h = '';
  for(let i = 0; i < 10; i++){
    const w = Math.max(0, Math.min(1, v - i)) * 100;
    h += `<span class="star"><svg viewBox="0 0 24 24"><path d="${STAR_PATH}" fill="rgba(255,255,255,.14)"/></svg><span class="fg" style="width:${w}%"><svg viewBox="0 0 24 24"><path d="${STAR_PATH}" fill="#d8b46a"/></svg></span></span>`;
  }
  return h;
}

/** Pages about the film elsewhere (TMDB films only; Letterboxd resolves TMDB ids itself). */
function links(f){
  if(f.source !== 'tmdb') return [];
  return [
    { name: 'TMDB', url: `https://www.themoviedb.org/movie/${f.id}` },
    f.imdbId && { name: 'IMDb', url: `https://www.imdb.com/title/${encodeURIComponent(f.imdbId)}/` },
    { name: 'Letterboxd', url: `https://letterboxd.com/tmdb/${f.id}/` },
  ].filter(Boolean);
}

const PROVIDER_GROUPS = ['stream', 'free', 'rent', 'buy'];
const ASK_DELAY_MS = 450;

/** "TMDB ↗ IMDb ↗ Letterboxd ↗" */
export const linksHTML = f => (links(f).length ? `<div class="links rv">${links(f).map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.name)} ↗</a>`).join('')}</div>` : '');

/** "Where to watch" block, filled in once the providers arrive. */
export async function fillWatch(p, f){
  const box = p.querySelector('.watch');
  if(!box) return;
  let w = null;
  try{ w = await getWatch(f.id); }catch(e){ w = 'error'; }
  if(!box.isConnected) return;
  /* The offline demo carries no streaming data: say where it will come from instead of hiding the block. */
  if(!w){ if(isDemo()) box.querySelector('.w-body').innerHTML = `<p class="w-none">${esc(t('watch.demo'))}</p>`; else box.remove(); return; }
  if(w === 'error'){ box.querySelector('.w-body').innerHTML = `<p class="w-none">${esc(t('watch.unavailable'))}</p>`; return; }
  const groups = PROVIDER_GROUPS.filter(g => w[g] && w[g].length);
  box.querySelector('.w-body').innerHTML = groups.length ? groups.map(g => `<div class="w-row"><span class="w-k">${esc(t('watch.' + g))}</span><span class="w-list">${w[g].map(pr =>
      `<span class="w-p" title="${esc(pr.name)}">${pr.logo && tmdbImage(pr.logo) ? `<img src="${tmdbImage(pr.logo)}" alt="${esc(pr.name)}" loading="lazy">` : `<b>${esc(pr.name)}</b>`}</span>`).join('')}</span></div>`).join('')
      + `<p class="w-src">${w.link ? `<a href="${esc(w.link)}" target="_blank" rel="noopener">${esc(t('watch.more'))} ↗</a> · ` : ''}${esc(t('watch.source'))}</p>`
    : `<p class="w-none">${esc(t('watch.none'))}</p>`;
}

export function makePanel(f, L){
  const vs = f.views, v = vs[vs.length - 1];
  const other = otherName(f) !== shownName(f) ? `<div class="orig rv">${esc(otherName(f))}</div>` : '';
  const prev = vs.length > 1
    ? `<div class="block rv"><div class="lbl">${esc(t('detail.previousViewings'))}</div>${vs.slice(0, -1).reverse().map(p =>
        `<div class="pv"><span>${fmtDate(p.date)}</span>${p.rating ? `<span class="pv-r">★ ${fmtScore(p.rating)}</span>` : ''}${contextLine(p) ? `<span class="pv-c">${esc(contextLine(p))}</span>` : ''}${p.note ? `<p>${esc(p.note)}</p>` : ''}</div>`).join('')}</div>`
    : '';
  const p = mk(`<section class="panel ${L.wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(shownName(f))}">
    <h1 class="h1 rv">${esc(shownName(f))}</h1>${other}
    <div class="meta rv">${esc(metaLine(f))}</div>
    <div class="rule rv"></div>
    <div class="block rv"><div class="lbl">${esc(vs.length > 1 ? t('detail.watchedNth', { n: vs.length }) : t('detail.watched'))}</div><div class="date">${fmtDate(v.date)}</div>${contextLine(v) ? `<div class="ctx-line">${esc(contextLine(v))}</div>` : ''}</div>
    ${v.rating ? `<div class="block rv"><div class="lbl">${esc(t('detail.rating'))}</div><div class="stars" aria-label="${esc(t('detail.ratingAria', { score: fmtScore(v.rating) }))}">${starsHTML(v.rating)}<span class="score">${fmtScore(v.rating)}</span></div></div>` : ''}
    ${v.note ? `<div class="block rv"><div class="lbl">${esc(t('detail.note'))}</div><p class="note">${esc(v.note)}</p></div>` : ''}
    ${prev}
    <div class="block rv about"><div class="lbl">${esc(t('facts.about'))}</div>${factsHTML(f)}</div>
    ${f.source === 'tmdb' && isLive() ? `<div class="block rv watch"><div class="lbl">${esc(t('watch.title'))}</div><div class="w-body"><p class="w-none">${esc(t('watch.loading'))}</p></div></div>` : ''}
    <div class="actions rv">
      <button class="btn" data-act="edit">${esc(t('detail.edit'))}</button>
      <button class="btn quiet" data-act="del">${esc(t('detail.delete'))}</button>
      <button class="btn quiet bi" data-act="trailer" hidden>${ICON.play}${esc(t('detail.trailer'))}</button>
    </div>
    ${linksHTML(f)}
    ${alsoLikedHTML()}
    </section>`);
  Object.assign(p.style, { left: L.panel.left + 'px', width: L.panel.width + 'px' });
  if(!L.wide) Object.assign(p.style, { top: L.panel.top + 'px', bottom: '42px' });   // the hint line stays below it
  p.querySelector('[data-act=edit]').onclick = () => state.open && openEditModal(state.open.i);
  p.querySelector('[data-act=del]').onclick = () => state.open && deleteBook(state.open.i);
  /* The trailer button appears once we know there is one (older books look it up once). */
  const trBtn = p.querySelector('[data-act=trailer]');
  const known = f.trailer !== undefined;
  trailerOf(f).then(tr => {
    if(!known && f.trailer !== undefined) scheduleSave();       // looked up for the first time: keep it
    if(!tr || !trBtn.isConnected) return;
    trBtn.hidden = false;
    trBtn.onclick = () => playTrailer(tr, shownName(f));
  });
  document.body.appendChild(p);
  bindOverview(p);
  /* Flipping quickly through books with ← → shouldn't ask the Worker about each one on the way:
     ask once the reader stays on a film for a moment. */
  setTimeout(() => { if(p.isConnected){ fillWatch(p, f); fillAlsoLiked(p, f); fillMissingFacts(p, f); } }, ASK_DELAY_MS);
  return p;
}

/**
 * Books saved before the plot (or genres, director) were part of the film details get them once
 * from the catalog; they are kept with the book.
 */
async function fillMissingFacts(p, f){
  if(f.source !== 'tmdb' || !isLive() || (f.overview !== undefined && f.genres && f.directors)) return;
  let m;
  try{ m = await getMovie(f.id); }catch(e){ return; }
  let changed = false;
  ['overview', 'genres', 'directors', 'runtime', 'tmdbRating', 'tmdbVotes', 'imdbId', 'englishTitle', 'countries'].forEach(k => {
    if(m[k] !== undefined && (f[k] === undefined || f[k] === null || (Array.isArray(f[k]) && !f[k].length && m[k].length))){ f[k] = m[k]; changed = true; }
  });
  if(!changed) return;
  scheduleSave();
  if(!p.isConnected) return;
  p.querySelector('.meta').textContent = metaLine(f);
  const about = p.querySelector('.about');
  about.innerHTML = `<div class="lbl">${esc(t('facts.about'))}</div>${factsHTML(f)}`;
  bindOverview(about);
}

/** Stagger the panel's blocks in. */
export function revealPanel(p, delay){
  [...p.querySelectorAll('.rv')].forEach((el, n) => {
    el.animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: state.reduced ? 200 : dur(620), delay: state.reduced ? 0 : dur(delay + n * 65), easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'both' });
  });
}
