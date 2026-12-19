/**
 * Films to watch: a small stack of books lying on top of the first bookcase (the newest few), and
 * a list dialog with all of them. "Watched" sends a film through the usual add form onto a shelf;
 * "What should I watch tonight?" picks one at random.
 */
import { ICON } from '../ui/icons.js';
import { caseEls, cam, state, ui, watchlist } from '../core/state.js';
import { esc, mk, uuid } from '../core/util.js';
import { TEMPLATES } from '../data/sample.js';
import { scheduleSave } from '../db/store.js';
import { playTrailer, trailerOf } from '../detail/trailer.js';
import { openAddModal, openEntry } from '../forms/add.js';
import { fmtDate, t } from '../i18n/index.js';
import { otherName, prep, shownName } from '../library/books.js';
import { autoColor, ensurePosterColor, posterHTML } from '../shelf/poster.js';
import { CASE_ART } from '../shelf/rig.js';
import { ART_SCALE } from '../shelf/room.js';
import { fitTitle, spineHTML } from '../shelf/spine.js';
import { closeModal, modalHead, openModal } from '../ui/modal.js';
import { fillRecs, openRecs } from '../recs/recs-ui.js';
import { openFilm } from '../detail/film-view.js';
import { toast } from '../ui/toast.js';

/** How many books the stack on the bookcase shows (the rest are counted on its tag). */
const STACK_MAX = 5;
/** The cornice's top edge in the artwork (artwork pixels). The stack stands a few pixels lower,
    behind the edge, so it reads as lying further back on the top. */
const CORNICE_TOP = 57, SET_BACK = 3;

export const inWatchlist = id => watchlist.find(w => w.id === id) || null;

/** Add a film (a catalog Movie) to the list. Returns false when it is already there. */
export async function addToWatchlist(e, spineName){
  if(inWatchlist(e.id)) return false;
  const w = structuredClone(e);
  delete w.partial;
  Object.assign(w, { uid: uuid(), spineName: spineName || 'title', template: TEMPLATES[Math.abs(e.id) % 4], posterIdx: 0, colorMode: 'auto', addedAt: new Date().toISOString() });
  await ensurePosterColor(w, 0);
  w.color = autoColor(w);
  watchlist.unshift(w);
  scheduleSave();
  renderStack();
  return true;
}

/** Remove a film from the list (watched, or no longer wanted). Returns the entry. */
export function takeFromWatchlist(id){
  const k = watchlist.findIndex(w => w.id === id);
  if(k < 0) return null;
  const [w] = watchlist.splice(k, 1);
  scheduleSave();
  renderStack();
  return w;
}

/** A watchlist entry dressed as a book (size, spine metrics) for drawing. */
function asBook(w){
  const b = { ...w, views: [{ date: (w.addedAt || '').slice(0, 10), rating: 0, note: '' }] };
  prep(b);
  return b;
}

/* ---------- The stack on the bookcase ---------- */

/** Small, stable irregularities so the stack looks placed by hand. */
const jitter = (uid, k, range) => {
  let h = 0;
  for(const ch of uid + k) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return ((h >>> 0) % 1000) / 1000 * range * 2 - range;
};

export function renderStack(){
  document.querySelectorAll('.wl').forEach(el => el.remove());
  const host = caseEls[0];
  if(!host) return;
  const shown = watchlist.slice(0, STACK_MAX).reverse();          // the newest lies on top
  const left = (cam.tall ? 4 : CASE_ART.bays[0][0] + 26) * ART_SCALE;     // tall: clear of the crest
  const el = mk(`<div class="wl" style="left:${left.toFixed(1)}px;top:${((CORNICE_TOP + SET_BACK) * ART_SCALE).toFixed(1)}px">
    <button class="wl-stack" type="button" aria-label="${esc(t('watchlist.open', { n: watchlist.length }))}">${shown.map(w => {
      const b = asBook(w);
      return `<span class="wl-book" style="--T:${b.T};--H:${b.H};--dx:${jitter(w.uid, 'x', 9).toFixed(1)}px;--rot:${jitter(w.uid, 'r', .9).toFixed(2)}deg">${spineHTML(b, 1)}</span>`;
    }).join('')}</button>
    <button class="wl-tag" type="button">${esc(t('watchlist.tag'))}${watchlist.length ? ` · ${watchlist.length}` : ''}</button></div>`);
  host.prepend(el);                                               // behind the bookcase picture
  el.querySelectorAll('.wl-book').forEach((node, k) => fitTitle(node.querySelector('.sp-title'), asBook(shown[k])));
  el.querySelector('.wl-stack').onclick = e => { e.stopPropagation(); openWatchlist(); };
  el.querySelector('.wl-tag').onclick = e => { e.stopPropagation(); openWatchlist(); };
}

/* ---------- The list ---------- */

export function openWatchlist(){
  if(ui.carry || state.open || state.busy) return;
  const m = openModal(`${modalHead(t('watchlist.title'))}<div class="m-body wl-body"></div>`);
  renderList(m);
}

function renderList(m, pickedUid){
  const body = m.querySelector('.wl-body');
  /* Suggestions under the list: adding one puts it straight onto the list above. */
  const recs = `<section class="wl-recs"><div class="wl-recs-h"><h3>${esc(t('recs.title'))}</h3><button class="link" data-act="allRecs">${esc(t('recs.all'))} →</button></div><div class="recs-box"></div></section>`;
  const withRecs = () => {
    fillRecs(body.querySelector('.recs-box'), { limit: 5, onAdd: () => renderList(m) });
    body.querySelector('[data-act=allRecs]').onclick = () => { closeModal(true); openRecs(); };
  };
  if(!watchlist.length){
    body.innerHTML = `<p class="empty">${esc(t('watchlist.empty'))}</p>
      <div class="m-actions"><button class="btn primary" data-act="add">${esc(t('watchlist.add'))}</button></div>${recs}`;
    body.querySelector('[data-act=add]').onclick = () => { closeModal(true); openAddModal(); };
    withRecs();
    return;
  }
  const picked = pickedUid && watchlist.find(w => w.uid === pickedUid);
  body.innerHTML = `
    <div class="wl-top"><button class="btn" data-act="pick">🎲 ${esc(t('watchlist.pick'))}</button>
      <button class="btn quiet" data-act="add">+ ${esc(t('watchlist.add'))}</button></div>
    ${picked ? pickCard(picked) : ''}
    <div class="wl-list">${watchlist.map(w => `
      <div class="wl-row${w === picked ? ' on' : ''}" data-uid="${w.uid}">
        <button class="row-open" data-act="open" aria-label="${esc(t('recs.details', { title: shownName(w) }))}">
          <span class="thumb">${posterHTML(w, 0, 'w185', 40)}</span>
          <span class="rt"><b>${esc(shownName(w))}</b>${otherName(w) !== shownName(w) ? `<i>${esc(otherName(w))}</i>` : ''}
            <small>${esc([w.year, (w.directors || [])[0]].filter(Boolean).join(' · '))}${w.addedAt ? ` · ${esc(t('watchlist.added', { date: fmtDate(w.addedAt.slice(0, 10), { day: 'numeric', month: 'short' }) }))}` : ''}</small></span></button>
        <span class="wl-acts">
          <button class="btn" data-act="watched">${esc(t('watchlist.watched'))}</button>
          <button class="wl-ic" data-act="trailer" aria-label="${esc(t('detail.trailer'))}" title="${esc(t('detail.trailer'))}">${ICON.play}</button>
          <button class="wl-ic" data-act="remove" aria-label="${esc(t('watchlist.remove'))}" title="${esc(t('watchlist.remove'))}">${ICON.close}</button>
        </span></div>`).join('')}</div>${recs}`;
  withRecs();
  const byUid = uid => watchlist.find(w => w.uid === uid);
  body.querySelector('[data-act=pick]').onclick = () => pickTonight(m);
  body.querySelector('[data-act=add]').onclick = () => { closeModal(true); openAddModal(); };
  body.querySelectorAll('[data-uid]').forEach(row => {
    const w = byUid(row.dataset.uid);
    row.querySelector('[data-act=watched]').onclick = () => markWatched(w);
    row.querySelector('[data-act=open]').onclick = () => openFilm(w, { onChange: () => m.isConnected && renderList(m) });
    row.querySelector('[data-act=remove]').onclick = () => {
      takeFromWatchlist(w.id);
      renderList(m);
      toast(t('watchlist.removed', { title: shownName(w) }), { label: t('delete.undo'), fn: () => {
        if(inWatchlist(w.id)) return;
        watchlist.splice(0, 0, w); watchlist.sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || ''));
        scheduleSave(); renderStack();
        if(m.isConnected) renderList(m);
      } }, 8000);
    };
    bindTrailerButton(row.querySelector('[data-act=trailer]'), w);
  });
  const card = body.querySelector('.wl-pick');
  if(card){
    card.querySelector('[data-act=watched]').onclick = () => markWatched(picked);
    card.querySelector('[data-act=again]').onclick = () => pickTonight(m);
    card.querySelector('[data-act=open]').onclick = () => openFilm(picked, { onChange: () => m.isConnected && renderList(m) });
    bindTrailerButton(card.querySelector('[data-act=trailer]'), picked);
  }
}

/** A trailer button: hidden for films that turn out to have none (looked up once). */
function bindTrailerButton(btn, w){
  if(!btn) return;
  if(w.trailer === null || (w.source !== 'tmdb' && !w.trailer)){ btn.hidden = true; return; }
  btn.onclick = async () => {
    btn.disabled = true;
    const tr = await trailerOf(w);
    btn.disabled = false;
    scheduleSave();
    if(tr) playTrailer(tr, shownName(w));
    else { btn.hidden = true; toast(t('detail.noTrailer')); }
  };
}

const pickCard = w => `<div class="wl-pick">
  <button class="wl-pick-poster" data-act="open" aria-label="${esc(t('recs.details', { title: shownName(w) }))}">${posterHTML(w, 0, 'w342')}</button>
  <div><div class="lbl">${esc(t('watchlist.tonight'))}</div>
    <div class="wl-pick-t">${esc(shownName(w))}</div>
    <div class="meta">${esc([w.year, (w.directors || [])[0], w.runtime ? t('watchlist.minutes', { n: w.runtime }) : ''].filter(Boolean).join(' · '))}</div>
    <div class="wl-pick-acts"><button class="btn primary" data-act="watched">${esc(t('watchlist.watched'))}</button>
      <button class="btn bi" data-act="trailer">${ICON.play}${esc(t('detail.trailer'))}</button>
      <button class="btn quiet" data-act="again">${esc(t('watchlist.again'))}</button></div></div></div>`;

/** Run a light through the list, slowing down, and stop on a random film. */
function pickTonight(m){
  if(!m.isConnected || !watchlist.length) return;
  const prevPick = m.querySelector('.wl-row.on');
  const pool = watchlist.length > 1 && prevPick ? watchlist.filter(w => w.uid !== prevPick.dataset.uid) : watchlist;
  const choice = pool[Math.floor(Math.random() * pool.length)];
  if(state.reduced || watchlist.length < 3){ renderList(m, choice.uid); return; }
  const card = m.querySelector('.wl-pick');
  if(card) card.remove();
  const rows = [...m.querySelectorAll('.wl-row')], target = rows.findIndex(r => r.dataset.uid === choice.uid);
  rows.forEach(r => r.classList.remove('on'));
  /* About two rounds, ending on the choice; each step a little longer than the last. */
  const steps = rows.length * 2 + ((target - 0 + rows.length) % rows.length);
  let k = 0, wait = 45;
  const tick = () => {
    if(!m.isConnected) return;
    rows.forEach((r, j) => r.classList.toggle('lit', j === k % rows.length));
    rows[k % rows.length].scrollIntoView({ block: 'nearest' });
    if(k >= steps){ setTimeout(() => m.isConnected && renderList(m, choice.uid), 350); return; }
    k++; wait *= 1.07;
    setTimeout(tick, wait);
  };
  tick();
}

/** Watched: the usual add form (date, rating, note); saving it takes the film off the list. */
function markWatched(w){
  closeModal(true);
  openEntry(w, w.spineName);
}
