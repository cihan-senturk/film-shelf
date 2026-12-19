/**
 * Add a film: search → pick → date / rating / note → place it on the shelf.
 * A rewatch in the same year joins the existing book instead of creating a second one.
 */
import { films, room, state, ui } from '../core/state.js';
import { esc, mk, todayISO } from '../core/util.js';
import { CatalogError, getMovie, isDemo, isLive, searchMovies, spineNameFor } from '../data/catalog.js';
import { scheduleSave } from '../db/store.js';
import { refreshBook } from './edit.js';
import { t } from '../i18n/index.js';
import { libraryBook, otherName, shownName, sortViews } from '../library/books.js';
import { pulseBook } from '../shelf/camera.js';
import { addNewBook } from '../shelf/carry.js';
import { ensurePosterColor, posterHTML } from '../shelf/poster.js';
import { closeModal, modalHead, openModal } from '../ui/modal.js';
import { bindDateChips, bindRating, bindRatingKeys, dateChipsHTML, ratingHTML } from '../ui/rating.js';
import { toast } from '../ui/toast.js';
import { bindContext, contextHTML } from '../ui/context.js';
import { addToWatchlist, inWatchlist, takeFromWatchlist } from '../watchlist/watchlist.js';
import { switchYear } from '../years/years.js';

/** Wait this long after the last keystroke before searching. */
const SEARCH_DEBOUNCE_MS = 350;
/** Shorter queries match almost everything: not worth a request. */
const MIN_QUERY = 2;

const errorKey = e => e instanceof CatalogError ? `add.error.${e.code}` : 'add.error.unavailable';

const titles = r => {
  const f = { ...r.e, spineName: r.spineName };
  const shown = shownName(f), other = otherName(f);
  return { shown, other };
};

export function openAddModal(){
  if(ui.carry || state.open || state.busy || ui.modal) return;
  const m = openModal(`${modalHead(t('add.title'))}<div class="m-body" id="mBody"></div>`);
  renderSearch(m, '');
}

function renderSearch(m, q){
  m.querySelector('h2').textContent = t('add.title');
  const body = m.querySelector('#mBody');
  body.innerHTML = `<label class="lbl" for="q">${esc(t('add.searchLabel'))}</label>
    <input id="q" class="q" type="text" placeholder="${esc(t('add.searchPlaceholder'))}" autocomplete="off" spellcheck="false">
    <div class="results" id="res" role="listbox" aria-live="polite"></div>
    <p class="m-foot">${esc(t(isDemo() ? 'add.sourceDemo' : isLive() ? 'add.sourceTmdb' : 'add.sourceSample'))}</p>`;
  const inp = body.querySelector('#q'), res = body.querySelector('#res');
  inp.value = q;
  let timer, sel = 0, list = [], ctrl = null, query = q;
  const message = key => { res.innerHTML = `<p class="empty">${esc(t(key))}</p>`; };
  const draw = () => {
    if(!list.length){ message(inp.value.trim() ? 'add.noResults' : 'add.searchExample'); return; }
    res.innerHTML = list.map((r, k) => {
      const { shown, other } = titles(r);
      const meta = [r.e.year, r.e.cast.slice(0, 2).join(', ')].filter(Boolean).join(' · ');
      return `<button class="res${k === sel ? ' on' : ''}" role="option" aria-selected="${k === sel}" data-k="${k}">
        <span class="thumb">${posterHTML(r.e, 0, 'w185', 40)}</span>
        <span class="rt"><b>${esc(shown)}</b>${other !== shown ? `<i>${esc(other)}</i>` : ''}
        <small>${esc(meta)}${libraryBook(r.e.id) ? ` · <em>${esc(t('add.inLibrary'))}</em>` : inWatchlist(r.e.id) ? ` · <em>${esc(t('add.inWatchlist'))}</em>` : ''}</small></span></button>`;
    }).join('');
    res.querySelectorAll('.res').forEach(b => { b.onclick = () => renderEntryForm(m, list[+b.dataset.k], query); });
  };
  const run = () => {
    clearTimeout(timer);
    if(ctrl) ctrl.abort();
    if(!inp.value.trim()){ list = []; draw(); return; }
    if(isLive() && !isDemo() && inp.value.trim().length < MIN_QUERY){ list = []; message('add.typeMore'); return; }
    if(!list.length) message('add.searching');
    timer = setTimeout(async () => {
      const text = inp.value;
      ctrl = new AbortController();
      try{
        const found = await searchMovies(text, ctrl.signal);
        if(text !== inp.value) return;                     // a newer search is on its way
        query = text;
        list = found.map(e => ({ e, spineName: spineNameFor(e, text) }));
        sel = 0;
        draw();
      }catch(e){
        if(e.name === 'AbortError') return;
        list = [];
        message(errorKey(e));
      }
    }, isLive() && !isDemo() ? SEARCH_DEBOUNCE_MS : 120);
  };
  inp.addEventListener('input', run);
  inp.addEventListener('keydown', e => {
    if(e.key === 'ArrowDown'){ e.preventDefault(); sel = Math.min(sel + 1, list.length - 1); draw(); }
    else if(e.key === 'ArrowUp'){ e.preventDefault(); sel = Math.max(sel - 1, 0); draw(); }
    else if(e.key === 'Enter' && list[sel]){ e.preventDefault(); renderEntryForm(m, list[sel], query); }
  });
  draw();
  if(q) run();
  setTimeout(() => inp.focus(), 40);
}

/** Search results carry little data; fetch the full film (runtime, cast, posters) before the form. */
async function renderEntryForm(m, r, q){
  if(r.e.partial){
    const body = m.querySelector('#mBody');
    body.innerHTML = `<p class="empty">${esc(t('add.loadingFilm'))}</p>`;
    try{
      const e = await getMovie(r.e.id);
      /* Details include the English title: searched by it, the spine shows it. */
      r = { ...r, e, spineName: spineNameFor(e, q) };
    }catch(e){
      body.innerHTML = `<p class="empty">${esc(t(errorKey(e)))}</p><div class="m-actions"><button class="btn quiet" id="back">← ${esc(t('add.pickAnother'))}</button></div>`;
      body.querySelector('#back').onclick = () => renderSearch(m, q);
      return;
    }
    if(!ui.modal || !m.isConnected) return;                // closed while loading
  }
  fillEntryForm(m, r, q);
}

/** Open the add form straight at the entry step for a known film (e.g. "Watched" in the watchlist). */
export function openEntry(e, spineName){
  if(ui.carry || state.open || state.busy || ui.modal) return;
  const m = openModal(`${modalHead(t('add.title'))}<div class="m-body" id="mBody"></div>`);
  renderEntryForm(m, { e, spineName: spineName || 'title' }, '');
}

function fillEntryForm(m, r, q){
  const e = r.e, { shown, other } = titles(r);
  const today = todayISO();
  let existing = libraryBook(e.id, +today.slice(0, 4));
  m.querySelector('h2').textContent = t(existing ? 'add.rewatchTitle' : 'add.title');
  const body = m.querySelector('#mBody');
  body.innerHTML = `
    <div class="pick"><span class="thumb lg">${posterHTML(e, 0, 'w185', 88)}</span>
      <div><div class="pk-t">${esc(shown)}</div>${other !== shown ? `<div class="pk-o">${esc(other)}</div>` : ''}
      <div class="meta">${esc([e.year, e.cast.join(', ')].filter(Boolean).join(' · '))}</div>
      <button class="link" id="chg">← ${esc(t('add.pickAnother'))}</button></div></div>
    ${existing ? `<div class="info">${esc(t('add.rewatchInfo', { year: today.slice(0, 4) }))}</div>` : ''}
    ${inWatchlist(e.id) ? `<div class="info wl-info">${esc(t('add.fromWatchlist'))}</div>` : ''}
    <div class="grid2">
      <div><label class="lbl" for="dt">${esc(t('form.watchDate'))}</label><input id="dt" type="date" class="inp" value="${today}" max="${today}">${dateChipsHTML()}</div>
      <div><span class="lbl">${esc(t('form.rating'))} <span class="opt">${esc(t('form.optional'))}</span></span>${ratingHTML()}</div>
    </div>
    <label class="lbl" for="nt">${esc(t('form.note'))} <span class="opt">${esc(t('form.optional'))}</span></label>
    <textarea id="nt" class="inp ta" rows="4" placeholder="${esc(t('form.notePlaceholder'))}"></textarea>
    ${contextHTML({})}
    <div class="m-actions"><button class="btn quiet" id="cn">${esc(t('common.cancel'))}</button>
      <span class="spacer"></span>
      ${inWatchlist(e.id) ? '' : `<button class="btn" id="wlAdd" title="${esc(t('add.toWatchlistHint'))}">${esc(t('add.toWatchlist'))}</button>`}
      <button class="btn primary" id="sv">${esc(t(existing ? 'add.saveRewatch' : 'add.saveAndPlace'))}</button></div>`;
  const rating = bindRating(body.querySelector('.rate'), 0);
  const ctxView = {}, ctx = bindContext(body, ctxView);
  const wlBtn = body.querySelector('#wlAdd');
  if(wlBtn) wlBtn.onclick = async () => {
    wlBtn.disabled = true;
    await addToWatchlist(e, r.spineName);
    closeModal();
    toast(t('watchlist.addedToast', { title: titles(r).shown }));
  };
  bindDateChips(body, body.querySelector('#dt'));
  bindRatingKeys(body, () => rating);
  /* Moving the date to another year re-checks whether that year already has this film. */
  body.querySelector('#dt').addEventListener('input', ev => {
    const y = +(ev.target.value || today).slice(0, 4), ex = libraryBook(e.id, y);
    let info = body.querySelector('.info');
    if(ex && !info){ info = mk('<div class="info"></div>'); body.querySelector('.grid2').before(info); }
    if(info){ if(ex) info.textContent = t('add.rewatchInfo', { year: y }); else info.remove(); }
    body.querySelector('#sv').textContent = t(ex ? 'add.saveRewatch' : 'add.saveAndPlace');
    m.querySelector('h2').textContent = t(ex ? 'add.rewatchTitle' : 'add.title');
  });
  body.querySelector('#chg').onclick = () => renderSearch(m, q);
  body.querySelector('#cn').onclick = () => closeModal();
  body.querySelector('#sv').onclick = async () => {
    const date = body.querySelector('#dt').value || today;
    if(date > today){ toast(t('form.futureDate')); return; }
    ctx.flush();
    const view = { date, rating: rating.get(), note: body.querySelector('#nt').value.trim(), ...ctxView };
    takeFromWatchlist(e.id);                     // watched now: off the "to watch" list
    const y = +date.slice(0, 4);
    existing = libraryBook(e.id, y);
    if(!existing){
      /* The spine colour comes from the poster; sample it before the book appears (gives up quickly). */
      const btn = body.querySelector('#sv');
      btn.disabled = true;
      await ensurePosterColor(e, 0);
      btn.disabled = false;
    }
    closeModal();
    if(existing){
      existing.views.push(view);
      sortViews(existing);
      existing.updatedAt = new Date().toISOString();
      refreshBook(films.indexOf(existing));    // ribbon and rewatch dots
      scheduleSave();
      const go = () => pulseBook(films.indexOf(existing));
      if(y !== room.year) switchYear(y).then(go); else go();
      toast(t('add.rewatchAdded', { title: shownName(existing) }));
    } else if(y !== room.year) switchYear(y).then(() => addNewBook(e, view, r.spineName));
    else addNewBook(e, view, r.spineName);
  };
  setTimeout(() => body.querySelector('.rate').focus(), 40);   // date defaults to today; digits rate right away
}
