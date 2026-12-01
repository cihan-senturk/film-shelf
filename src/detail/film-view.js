/**
 * Film view: the details of a film that isn't a book on a shelf (yet) — on the watchlist, or
 * suggested. Laid out like a book's detail view: the poster large on the left, the panel on the
 * right (stacked on phones), over a blurred copy of the poster.
 */
import { films, state } from '../core/state.js';
import { esc, mk } from '../core/util.js';
import { getMovie, isLive } from '../data/catalog.js';
import { scheduleSave } from '../db/store.js';
import { openEntry } from '../forms/add.js';
import { fmtDate, t } from '../i18n/index.js';
import { otherName, shownName } from '../library/books.js';
import { addRecToWatchlist } from '../recs/recommend.js';
import { alsoLikedHTML, fillAlsoLiked } from '../recs/recs-ui.js';
import { pulseBook } from '../shelf/camera.js';
import { posterHTML } from '../shelf/poster.js';
import { ICON } from '../ui/icons.js';
import { closeModal } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { inWatchlist, renderStack, takeFromWatchlist } from '../watchlist/watchlist.js';
import { switchYear } from '../years/years.js';
import { bindOverview, factsHTML, metaLine } from './facts.js';
import { fillWatch, linksHTML } from './panel.js';
import { playTrailer, trailerOf, trailerOpen } from './trailer.js';

/** Details stored with a watchlist entry, filled in when they arrived later (the plot, genres…). */
const DETAIL_KEYS = ['overview', 'genres', 'directors', 'cast', 'runtime', 'tmdbRating', 'tmdbVotes', 'imdbId', 'englishTitle', 'trailer', 'countries'];

let current = null;

/**
 * Open a film. `film`: a watchlist entry or a (possibly partial) catalog film.
 * onChange: called after the film was added to / taken off the watchlist (to refresh a list behind).
 */
export async function openFilm(film, { onChange } = {}){
  closeFilm(true);
  const el = mk(`<div class="fv" role="dialog" aria-modal="true" aria-label="${esc(nameOf(film))}">
    <div class="fv-bd"><div class="bd-img">${posterHTML(film, 0, 'w342')}</div></div>
    <button class="x fv-x" aria-label="${esc(t('common.close'))}">${ICON.close}</button>
    <div class="fv-in"><div class="fv-poster">${posterHTML(film, 0, 'w780')}</div><section class="fv-panel panel"></section></div></div>`);
  document.body.appendChild(el);
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: state.reduced ? 120 : 260 });
  const view = current = { el, film, onChange, onKey: null };
  el.querySelector('.fv-x').onclick = () => closeFilm();
  el.querySelector('.fv-bd').onclick = () => closeFilm();
  view.onKey = e => {
    if(trailerOpen()) return;                     // the trailer closes first
    if(e.key === 'Escape'){ e.preventDefault(); e.stopImmediatePropagation(); closeFilm(); }
    else if(e.key === 'ArrowLeft' || e.key === 'ArrowRight') e.stopImmediatePropagation();   // not the books behind
  };
  addEventListener('keydown', view.onKey, true);
  render(view);
  el.querySelector('.fv-x').focus();

  /* Films from a list carry little; fetch the rest (cached). A watchlist entry keeps what arrived. */
  if(isLive() && film.source !== 'sample' && (film.partial || film.overview === undefined)){
    try{
      const full = await getMovie(film.id);
      if(current !== view) return;
      const w = inWatchlist(film.id);
      if(w){ let changed = false; DETAIL_KEYS.forEach(k => { if(full[k] !== undefined && w[k] === undefined){ w[k] = full[k]; changed = true; } }); if(changed) scheduleSave(); }
      view.film = { ...full, ...(w || {}), ...pick(full) };
      render(view);
    }catch(e){ /* the list data stays */ }
  }
}

const pick = full => Object.fromEntries(DETAIL_KEYS.filter(k => full[k] !== undefined && full[k] !== null).map(k => [k, full[k]]));
const nameOf = f => (f.spineName ? shownName(f) : f.title);
const otherOf = f => (f.spineName ? otherName(f) : f.originalTitle);
const onShelf = id => films.find(f => f.id === id && !f.deleted && f.place) || null;

function render(view){
  const f = view.film, panel = view.el.querySelector('.fv-panel');
  const w = inWatchlist(f.id), book = onShelf(f.id), name = nameOf(f), other = otherOf(f);
  /* A film can be both: watched before (on a shelf) and on the list to watch again. */
  const status = [
    w ? (w.addedAt ? t('film.inWatchlistSince', { date: fmtDate(w.addedAt.slice(0, 10), { day: 'numeric', month: 'long' }) }) : t('film.inWatchlist')) : '',
    book ? t('film.onShelf', { year: book.place.year }) : '',
  ].filter(Boolean).join(' · ');
  panel.innerHTML = `
    <h1 class="h1">${esc(name)}</h1>${other && other !== name ? `<div class="orig">${esc(other)}</div>` : ''}
    <div class="meta">${esc(metaLine(f))}</div>
    ${status ? `<div class="fv-status">${esc(status)}</div>` : ''}
    <div class="rule"></div>
    ${factsHTML(f)}
    ${f.source !== 'sample' && isLive() ? `<div class="block watch"><div class="lbl">${esc(t('watch.title'))}</div><div class="w-body"><p class="w-none">${esc(t('watch.loading'))}</p></div></div>` : ''}
    <div class="actions">
      ${w ? `<button class="btn primary" data-act="watched">${esc(t('watchlist.watched'))}</button>`
        : book ? '' : `<button class="btn primary" data-act="add">+ ${esc(t('recs.add'))}</button>`}
      ${book ? `<button class="btn${w ? ' quiet' : ' primary'}" data-act="shelf">${esc(t('film.showOnShelf'))}</button>` : ''}
      <button class="btn quiet bi" data-act="trailer" hidden>${ICON.play}${esc(t('detail.trailer'))}</button>
      ${w ? `<button class="btn quiet" data-act="remove">${esc(t('watchlist.remove'))}</button>` : ''}
    </div>
    ${linksHTML(f)}
    ${alsoLikedHTML()}`;
  bindOverview(panel);
  const act = name => panel.querySelector(`[data-act=${name}]`);
  if(act('add')) act('add').onclick = async e => {
    e.currentTarget.disabled = true;
    try{ await addRecToWatchlist(f); }catch(err){ e.currentTarget.disabled = false; toast(t('recs.error')); return; }
    toast(t('watchlist.addedToast', { title: name }));
    if(view.onChange) view.onChange();
    render(view);
  };
  if(act('watched')) act('watched').onclick = () => { closeFilm(true); closeModal(true); openEntry(w, w.spineName); };
  if(act('remove')) act('remove').onclick = () => {
    takeFromWatchlist(f.id);
    toast(t('watchlist.removed', { title: name }));
    if(view.onChange) view.onChange();
    render(view);
  };
  if(act('shelf')) act('shelf').onclick = async () => {
    closeFilm(true); closeModal(true);
    if(state.open) return;                         // a book is open: it stays in front
    await switchYear(book.place.year);
    pulseBook(films.indexOf(book));
  };
  const trBtn = act('trailer');
  trailerOf(f).then(tr => {
    if(!tr || !trBtn.isConnected) return;
    trBtn.hidden = false;
    trBtn.onclick = () => playTrailer(tr, name);
  });
  fillWatch(panel, f);
  /* "If you liked this" from here opens that film in this same view. */
  fillAlsoLiked(panel, f, { open: m => openFilm(m, { onChange: view.onChange }) });
}

export function closeFilm(instant){
  const view = current;
  if(!view) return;
  current = null;
  removeEventListener('keydown', view.onKey, true);
  if(instant || state.reduced) view.el.remove();
  else view.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200 }).finished.then(() => view.el.remove());
  renderStack();
}

export const filmOpen = () => !!current;
