/**
 * Edit a book: its viewings (date, rating, note) and its appearance (spine title, template,
 * colour, poster), with a live preview. Also delete, and moving viewings between years.
 */
import { bookEls, dur, films, room, rowEls, state, ui } from '../core/state.js';
import { esc, todayISO } from '../core/util.js';
import { TEMPLATES } from '../data/sample.js';
import { scheduleSave, store } from '../db/store.js';
import { close, dissolveOpen, refreshOpen } from '../detail/book3d.js';
import { fmtDate, t } from '../i18n/index.js';
import { APPEARANCE_KEYS, caseOfRow, hasEnglishTitle, prep, shownName, sortViews, sortViewsArr, twin, wU } from '../library/books.js';
import { runSearch, srch } from '../search/search.js';
import { pulseBook } from '../shelf/camera.js';
import { firstFit, layoutRow } from '../shelf/layout.js';
import { createBookEl } from '../shelf/room.js';
import { POSTER_KIND_KEYS, autoColor, ensurePosterColor, posterHTML } from '../shelf/poster.js';
import { TEMPLATE_KEYS, fitTitle, metrics, spineHTML } from '../shelf/spine.js';
import { closeModal, modalHead, openModal } from '../ui/modal.js';
import { bindDateChips, bindRating, bindRatingKeys, dateChipsHTML, ratingHTML } from '../ui/rating.js';
import { toast } from '../ui/toast.js';
import { bindContext, contextHTML } from '../ui/context.js';
import { switchYear } from '../years/years.js';

/** Classic binding colours offered next to the poster's own palette. */
const CLASSIC_COLORS = ['#5a1e24', '#1e2f4a', '#24402f', '#1c1a18', '#3a2a1c', '#d9c7a3'];

/** Text fields are saved this long after the last keystroke (and at once when they lose focus). */
const TYPING_SAVE_MS = 500;

/**
 * Edit a book. Every change is applied and saved as soon as it is made (no "Save" button);
 * a small "Saved" note in the corner confirms it.
 */
export function openEditModal(i){
  let f = films[i];
  let v = f.views[f.views.length - 1];            // the viewing shown in the form
  const sameTitles = f.title === f.originalTitle;
  const today = todayISO();
  const m = openModal(`${modalHead(t('edit.title'))}
    <div class="m-body"><div class="edit">
      <div class="ed-prev"><div class="ed-spine" style="--T:${f.T};--H:${f.H}"></div><div class="ed-cover"></div></div>
      <div class="ed-form">
        <div class="sec"><h3>${esc(t('edit.viewing'))}</h3><div class="views"></div>
          <div class="grid2"><div><label class="lbl" for="edt">${esc(t('form.date'))}</label><input id="edt" type="date" class="inp" max="${today}">${dateChipsHTML()}</div>
          <div><span class="lbl">${esc(t('form.rating'))}</span><div class="rate-slot"></div></div></div>
          <label class="lbl" for="ent">${esc(t('form.note'))} <span class="opt">${esc(t('form.optional'))}</span></label><textarea id="ent" class="inp ta" rows="3"></textarea><div class="ctx-slot"></div></div>
        <div class="sec"><h3>${esc(t('edit.book'))}</h3>
          <div class="row2"><span class="lbl">${esc(t('edit.shownTitle'))}</span><div class="seg" id="nm">
            <button data-v="title" ${sameTitles ? 'disabled' : ''}>${esc(t('edit.titleLocalized'))}</button><button data-v="original" ${sameTitles ? 'disabled' : ''}>${esc(t('edit.titleOriginal'))}</button>${hasEnglishTitle(f) ? `<button data-v="english">${esc(t('edit.titleEnglish'))}</button>` : ''}</div></div>
          <div class="row2"><label class="lbl" for="stt">${esc(t('edit.spineTitle'))} <span class="opt">${esc(t('edit.spineTitleHint'))}</span></label><input id="stt" class="inp wide-inp" maxlength="60"></div>
          <div class="row2"><span class="lbl">${esc(t('edit.template'))}</span><div class="tpls"></div></div>
          <div class="row2"><span class="lbl">${esc(t('edit.color'))}</span><div class="sw"></div></div>
          <div class="row2"><span class="lbl">${esc(t('edit.poster'))}</span><div class="posters"></div></div>
        </div>
      </div></div>
      <div class="m-actions"><button class="btn danger" id="edDel">${esc(t('detail.delete'))}</button><span class="spacer"></span>
        <span class="saved-note" id="edSaved" aria-live="polite"></span>
        <button class="btn primary" id="edDone">${esc(t('common.close'))}</button></div>
    </div>`, { wide: true });
  const $m = sel => m.querySelector(sel);

  /* ---------- Saving ---------- */
  let noteTimer = 0, titleTimer = 0, savedTimer = 0;
  const savedNote = () => {
    const el = $m('#edSaved');
    el.textContent = store.mode === 'idb' ? t('store.saved') : t('store.off');
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => el.classList.remove('on'), 1800);
  };
  /** The book's look changed: redraw it on the shelf, in the open detail view and here. */
  const commitLook = () => {
    if(titleTimer){ clearTimeout(titleTimer); titleTimer = 0; f.spineTitle = $m('#stt').value.trim() || undefined; }   // a pending short title goes along
    f.color = f.colorMode === 'auto' ? autoColor(f) : f.color;
    f.updatedAt = new Date().toISOString();
    refreshBook(films.indexOf(f));
    if(state.open && films[state.open.i] === f) refreshOpen();
    scheduleSave();
    renderTemplates();
    renderPreview();
    savedNote();
  };
  /** A viewing changed (rating, note, or a date within the same year). */
  const commitViews = () => {
    sortViews(f);
    f.updatedAt = new Date().toISOString();
    refreshBook(films.indexOf(f));                // ribbon / rewatch dots
    if(state.open && films[state.open.i] === f) refreshOpen();
    scheduleSave();
    savedNote();
  };

  /* ---------- Preview and appearance controls ---------- */
  const renderPreview = () => {
    $m('.ed-spine').innerHTML = spineHTML(f, 1);
    fitTitle($m('.ed-spine .sp-title'), f);
    $m('.ed-cover').innerHTML = posterHTML(f);
    $m('#stt').placeholder = shownName({ ...f, spineTitle: undefined });
    $m('#nm').querySelectorAll('button').forEach(btn => btn.classList.toggle('on', btn.dataset.v === f.spineName));
    $m('.tpls').querySelectorAll('.tpl').forEach(btn => btn.classList.toggle('on', btn.dataset.k === f.template));
    markSwatches();
  };
  const renderTemplates = () => {
    $m('.tpls').innerHTML = TEMPLATES.map(k => {
      const u = { ...f, template: k };
      u.m = metrics(u);
      const name = esc(t(TEMPLATE_KEYS[k]));
      return `<button class="tpl${k === f.template ? ' on' : ''}" data-k="${k}" title="${name}"><span class="mini" style="--T:${f.T};--H:${f.H}">${spineHTML(u, 1)}</span><small>${name}</small></button>`;
    }).join('');
    $m('.tpls').querySelectorAll('.tpl').forEach(btn => { btn.onclick = () => { f.template = btn.dataset.k; f.m = metrics(f); commitLook(); }; });
  };
  /* Swatches are rebuilt only when the poster changes: rebuilding them would also replace the
     colour input and close its picker while the user is still choosing. */
  const renderSwatches = () => {
    const pst = f.posters[f.posterIdx || 0];
    const swatches = [pst && pst.color, pst && pst.p1, pst && pst.p2, pst && pst.p3, ...CLASSIC_COLORS].filter((c, k, a) => c && a.indexOf(c) === k);
    $m('.sw').innerHTML = `<button class="chip" data-auto="1">${esc(t('edit.colorFromPoster'))}</button>` +
      swatches.map(c => `<button class="swc" data-c="${c}" style="background:${c}" aria-label="${esc(t('edit.colorAria', { color: c }))}"></button>`).join('') +
      `<input type="color" value="${f.color}" aria-label="${esc(t('edit.customColor'))}">`;
    $m('.sw').querySelectorAll('[data-c]').forEach(btn => { btn.onclick = () => { f.colorMode = 'custom'; f.color = btn.dataset.c; commitLook(); }; });
    $m('.sw [data-auto]').onclick = () => { f.colorMode = 'auto'; commitLook(); };
    let frame = 0;
    $m('.sw input').oninput = e => {
      f.colorMode = 'custom'; f.color = e.target.value;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(commitLook);   // at most one redraw per frame while dragging in the picker
    };
    markSwatches();
  };
  const markSwatches = () => {
    const sw = $m('.sw');
    sw.querySelector('[data-auto]').classList.toggle('on', f.colorMode === 'auto');
    sw.querySelectorAll('[data-c]').forEach(b => b.classList.toggle('on', f.colorMode === 'custom' && f.color.toLowerCase() === b.dataset.c.toLowerCase()));
    const input = sw.querySelector('input');
    if(document.activeElement !== input) input.value = f.color;
  };
  const renderPosters = () => {
    $m('.posters').innerHTML = f.posters.map((p, k) =>
      `<button class="pst${k === (f.posterIdx || 0) ? ' on' : ''}" data-k="${k}"><span class="thumb">${posterHTML(f, k, 'w185', 64)}</span>${esc(t(POSTER_KIND_KEYS[p.kind]))}</button>`).join('');
    $m('.posters').querySelectorAll('.pst').forEach(btn => {
      btn.onclick = async () => {
        f.posterIdx = +btn.dataset.k;
        renderPosters();
        commitLook();
        /* Real posters: sample the new poster's colour, then use it if the colour follows the poster. */
        const c = await ensurePosterColor(f, f.posterIdx);
        if(c && m.isConnected){ renderSwatches(); if(f.colorMode === 'auto') commitLook(); }
      };
    });
  };

  /* ---------- Viewing (date, rating, note) ---------- */
  let rating = null, ctx = null;
  const loadView = () => {
    $m('.ctx-slot').innerHTML = contextHTML(v);
    ctx = bindContext($m('.ctx-slot'), v, commitViews);
    $m('#edt').value = v.date;
    $m('#ent').value = v.note || '';
    $m('.rate-slot').innerHTML = ratingHTML();
    rating = bindRating($m('.rate-slot .rate'), v.rating, r => { v.rating = r; commitViews(); });
    $m('.views').innerHTML = f.views.length > 1 ? f.views.map((x, k) =>
      `<button class="chip${x === v ? ' on' : ''}" data-k="${k}">${fmtDate(x.date, { day: 'numeric', month: 'short', year: 'numeric' })}</button>`).join('') : '';
    $m('.views').querySelectorAll('.chip').forEach(btn => { btn.onclick = () => { ctx.flush(); flushNote(); v = f.views[+btn.dataset.k]; loadView(); }; });
  };
  const flushNote = () => {
    if(!noteTimer) return;
    clearTimeout(noteTimer); noteTimer = 0;
    v.note = $m('#ent').value.trim();
    commitViews();
  };
  $m('#ent').oninput = () => { clearTimeout(noteTimer); noteTimer = setTimeout(flushNote, TYPING_SAVE_MS); };
  $m('#ent').onblur = flushNote;

  /* A date is applied once complete. Moving a viewing to another year moves it to that year's book,
     so the dialog closes and the shelf shows where it went. */
  $m('#edt').addEventListener('input', e => {
    const date = e.target.value;
    if(!date || date === v.date) return;
    if(date > today){ toast(t('form.futureDate')); return; }
    flushNote();
    if(+date.slice(0, 4) === f.place.year){
      v.date = date;
      commitViews();
      loadView();
      return;
    }
    const views = f.views.map(x => (x === v ? { ...x, date } : { ...x }));
    closeModal();
    applyViews(films.indexOf(f), views);
  });

  /* ---------- Titles ---------- */
  $m('#stt').value = f.spineTitle || '';
  $m('#stt').oninput = e => {
    clearTimeout(titleTimer);
    titleTimer = setTimeout(commitLook, TYPING_SAVE_MS);
  };
  $m('#nm').querySelectorAll('button').forEach(btn => { btn.onclick = () => { f.spineName = btn.dataset.v; commitLook(); }; });

  /* ---------- Close / delete ---------- */
  const finish = () => {
    if(ctx) ctx.flush();
    flushNote();
    if(titleTimer) commitLook();
  };
  $m('#edDone').onclick = () => { finish(); closeModal(); };
  m.closest('.modal-bg').addEventListener('pointerdown', e => { if(e.target === e.currentTarget) finish(); }, true);
  $m('.m-x').addEventListener('click', finish, true);
  addEventListener('keydown', function onEsc(e){
    if(!m.isConnected){ removeEventListener('keydown', onEsc, true); return; }
    if(e.key === 'Escape') finish();
  }, true);
  $m('#edDel').onclick = () => { finish(); deleteBook(films.indexOf(f)); };

  bindRatingKeys(m, () => rating);
  bindDateChips(m, $m('#edt'));
  renderTemplates();
  renderSwatches();
  renderPosters();
  loadView();
  renderPreview();
}

/** Re-render a book's spine after its appearance changed. */
export function refreshBook(i){
  const f = films[i], el = bookEls[i];
  if(srch.q) setTimeout(runSearch, 0);
  if(!el) return;
  f.m = metrics(f);
  f.fit = { fs: 12, ls: '.04em', wrap: false, st: 100 };
  el.firstElementChild.innerHTML = spineHTML(f, 1);
  f.fit = fitTitle(el.querySelector('.sp-title'), f);
  el.setAttribute('aria-label', `${shownName(f)}, ${f.year}`);
}

/** How long "Undo" stays offered after a delete. */
const UNDO_MS = 8000;

/** Delete a book right away and offer to undo it (no confirmation dialog in the way). */
export function deleteBook(i){
  const f = films[i], el = bookEls[i], s = state.open;
  const place = { ...f.place }, name = shownName(f);
  if(ui.modal) closeModal();
  if(s && s.i === i) dissolveOpen(s);
  /* Deleted books keep their slot in `films` (flagged) so indices held by listeners stay valid. */
  f.deleted = true; f.place = null; f.held = false;
  scheduleSave();
  if(srch.q) setTimeout(runSearch, 0);
  if(el){ el.remove(); bookEls[i] = undefined; }
  layoutRow(place.row);
  toast(t('delete.done', { title: name }), { label: t('delete.undo'), fn: () => restoreBook(i, place) }, UNDO_MS);
}

/** Put a deleted book back where it was (neighbours that moved in meanwhile make room). */
function restoreBook(i, place){
  const f = films[i];
  if(!f.deleted) return;
  f.deleted = false;
  f.place = place;
  if(place.year === room.year && rowEls[place.row]){
    createBookEl(i);
    layoutRow(place.row);
    pulseBook(i);
  }
  scheduleSave();
  if(srch.q) setTimeout(runSearch, 0);
  toast(t('delete.restored', { title: shownName(f) }));
}

/**
 * Apply edited viewings, which may now fall in different years. A book lives on one year's shelf:
 *  - If viewings remain in the book's own year, the book stays; viewings from other years move there.
 *  - If none remain, the book itself moves to its latest viewing's year (the detail view stays open
 *    and the room changes behind it).
 *  - In a target year that already has this film, viewings join that book; otherwise a new book with
 *    the same appearance is created there.
 */
function applyViews(i, views){
  const f = films[i], now = new Date().toISOString(), curYear = f.place.year, s = state.open;
  const groups = new Map();
  sortViewsArr(views).forEach(v => {
    const y = +v.date.slice(0, 4);
    if(!groups.has(y)) groups.set(y, []);
    groups.get(y).push(v);
  });
  const home = groups.has(curYear) ? curYear : Math.max(...groups.keys());
  const moves = [];
  for(const [y, vs] of groups){
    if(y === home) continue;
    let target = twin(f, y);
    const merged = !!target;
    if(target){ target.views.push(...vs); sortViews(target); target.updatedAt = now; }
    else {
      target = Object.fromEntries(APPEARANCE_KEYS.filter(k => f[k] !== undefined).map(k => [k, structuredClone(f[k])]));
      target.views = vs;
      prep(target);
      const spot = firstFit(wU(target), y);
      target.place = { year: y, row: spot.row, x: spot.x };
      films.push(target);
    }
    moves.push({ year: y, n: vs.length, merged, j: films.indexOf(target) });
  }
  f.views = groups.get(home);
  f.updatedAt = now;

  let shown = i, moved = false, mergedHome = false;
  if(home !== curYear){
    moved = true;
    const oldRow = f.place.row, target = twin(f, home);
    if(target){
      /* Merge into that year's book; the detail view switches to it. */
      target.views.push(...f.views); sortViews(target); target.updatedAt = now;
      f.deleted = true; f.place = null; f.held = false;
      if(bookEls[i]){ bookEls[i].remove(); bookEls[i] = undefined; }
      shown = films.indexOf(target);
      mergedHome = true;
      if(s && s.i === i){ s.i = shown; target.held = true; s.c.g.f = target; }
    } else {
      const spot = firstFit(wU(f), home);
      f.place = { year: home, row: spot.row, x: spot.x };
      if(bookEls[i]){ bookEls[i].remove(); bookEls[i] = undefined; }
    }
    layoutRow(oldRow);
  }
  refreshBook(shown);
  if(s && s.i === shown) refreshOpen();
  scheduleSave();
  if(moved) switchYear(home, { caseIdx: caseOfRow(films[shown].place.row) });

  const parts = [];
  if(moved) parts.push(t(mergedHome ? 'edit.bookMerged' : 'edit.bookMoved', { year: home }));
  moves.forEach(o => parts.push(t(o.merged ? 'edit.viewsJoined' : 'edit.viewsNewBook', { n: o.n, year: o.year })));
  if(!parts.length){ toast(t('common.saved')); return; }
  const last = moves[moves.length - 1];
  toast(parts.join(' · '), last ? {
    label: t('edit.goToYear', { year: last.year }),
    fn: () => {
      const go = () => switchYear(last.year, { caseIdx: caseOfRow(films[last.j].place.row) }).then(() => pulseBook(last.j));
      if(state.open){ close(); setTimeout(go, dur(1500)); } else go();
    },
  } : null);
}
