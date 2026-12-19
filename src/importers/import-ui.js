/**
 * "Import from Letterboxd" (in Settings): choose the export → see what's in it → match the films on
 * TMDB → check the unsure and missing ones → place everything on the shelves.
 */
import { room, ui } from '../core/state.js';
import { esc } from '../core/util.js';
import { getMovie, isDemo, isLive, searchMovies } from '../data/catalog.js';
import { saveNow } from '../db/store.js';
import { fmtNumber, t } from '../i18n/index.js';
import { posterHTML } from '../shelf/poster.js';
import { renderRoom } from '../shelf/room.js';
import { closeModal, modalHead, openModal } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { switchYear } from '../years/years.js';
import { renderStack } from '../watchlist/watchlist.js';
import { applyImport, matchOne, pool, readExport } from './letterboxd.js';
import { planImport } from './letterboxd-plan.js';
import { planImdb } from './imdb-plan.js';
import { matchImdb, readImdbFiles } from './imdb.js';

/**
 * Where the films come from. Each source reads its files into the same plan (films with viewings,
 * a watchlist) and finds each film on TMDB its own way; the steps after that are shared.
 * `texts`: the keys this source words differently (under importImdb.* for IMDb).
 */
const SOURCES = {
  letterboxd: { id: 'letterboxd', texts: new Set(),
    read: async files => planImport(await readExport(files)), match: matchOne },
  imdb: { id: 'imdb', texts: new Set(['title', 'how1', 'how2', 'how3', 'chooseHint', 'nothing', 'unreadable', 'matchHint', 'lb']),
    read: async files => planImdb(await readImdbFiles(files)), match: matchImdb },
};
let SRC = SOURCES.letterboxd;
const textKey = k => (SRC.texts.has(k) ? 'importImdb.' : 'import.') + k;
const IL = (k, p) => esc(t(textKey(k), p));
const impNum = n => fmtNumber(n);

export const openLetterboxdImport = () => openImport('letterboxd');
export const openImdbImport = () => openImport('imdb');

function openImport(source){
  closeModal(true);
  SRC = SOURCES[source];
  const m = openModal(`${modalHead(t(textKey('title')))}<div class="m-body imp"></div>`);
  stepChoose(m);
}

const impBody = m => m.querySelector('.imp');

/* ---------- 1. Choose the file ---------- */
function stepChoose(m, error){
  impBody(m).innerHTML = `
    <ol class="imp-how"><li>${IL('how1')}</li><li>${IL('how2')}</li><li>${IL('how3')}</li></ol>
    ${isLive() ? (isDemo() ? `<div class="info">${IL('demoNote')}</div>` : '') : `<div class="info">${IL('sampleNote')}</div>`}
    <label class="imp-drop"><input type="file" accept=".zip,.csv,application/zip,text/csv" multiple>
      <b>${IL('choose')}</b><span>${IL('chooseHint')}</span></label>
    ${error ? `<p class="imp-err">${esc(error)}</p>` : ''}`;
  const input = impBody(m).querySelector('input');
  const drop = impBody(m).querySelector('.imp-drop');
  const take = async files => {
    if(!files.length) return;
    impBody(m).innerHTML = `<p class="empty">${IL('reading')}</p>`;
    try{
      const plan = await SRC.read([...files]);
      if(!plan.films.length && !plan.undated.length && !plan.watchlist.length){ stepChoose(m, t(textKey('nothing'))); return; }
      stepSummary(m, plan);
    }catch(e){
      console.error(e);
      stepChoose(m, t(textKey('unreadable')));
    }
  };
  input.onchange = () => take(input.files);
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); take(e.dataTransfer.files); });
}

/* ---------- 2. What's in it ---------- */
function stepSummary(m, plan){
  const years = [...new Set(plan.films.flatMap(f => f.views.map(v => +v.date.slice(0, 4))))].sort();
  impBody(m).innerHTML = `
    <div class="imp-stats">
      <div><b>${impNum(plan.viewings)}</b><span>${IL('viewings')}</span></div>
      <div><b>${impNum(plan.films.length)}</b><span>${IL('films')}</span></div>
      <div><b>${years.length ? (years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : years[0]) : '—'}</b><span>${IL('years')}</span></div>
    </div>
    ${SRC.id === 'imdb' ? `<div class="info">${IL('imdbDates')}</div>` : ''}
    ${plan.skipped ? `<p class="note-s">${IL('imdbSkipped', { n: plan.skipped })}</p>` : ''}
    ${plan.undated.length ? `<label class="switch"><input type="checkbox" id="impUndated"><span>${IL('undated', { n: plan.undated.length })}</span></label><p class="note-s">${IL('undatedHint')}</p>` : ''}
    ${plan.watchlist.length ? `<label class="switch"><input type="checkbox" id="impWl" checked><span>${IL('watchlist', { n: plan.watchlist.length })}</span></label>` : ''}
    <p class="note-s">${IL('matchHint')}</p>
    <div class="m-actions"><button class="btn quiet" data-act="back">← ${IL('back')}</button><button class="btn primary" data-act="go">${IL('match')}</button></div>`;
  impBody(m).querySelector('[data-act=back]').onclick = () => stepChoose(m);
  impBody(m).querySelector('[data-act=go]').onclick = () => {
    const undated = !!(impBody(m).querySelector('#impUndated') || {}).checked;
    const wl = !!(impBody(m).querySelector('#impWl') || {}).checked;
    stepMatch(m, [...plan.films, ...(undated ? plan.undated : [])], wl ? plan.watchlist : []);
  };
}

/* ---------- 3. Match on TMDB ---------- */
async function stepMatch(m, items, wlItems){
  const all = [...items.map(it => ({ ...it, wl: false })), ...wlItems.map(it => ({ ...it, wl: true }))];
  impBody(m).innerHTML = `<p class="imp-prog-t">${IL('matching', { done: 0, total: all.length })}</p><div class="imp-bar"><i></i></div><p class="note-s">${IL('matchingHint')}</p>`;
  const prog = (done, total) => {
    if(!m.isConnected) return;
    impBody(m).querySelector('.imp-prog-t').textContent = t('import.matching', { done, total });
    impBody(m).querySelector('.imp-bar i').style.width = (done / total * 100) + '%';
  };
  await pool(all, async it => { if(m.isConnected) Object.assign(it, await SRC.match(it)); }, prog);
  if(!m.isConnected) return;
  stepReview(m, all);
}

/* ---------- 4. Check ---------- */
function stepReview(m, all){
  const ok = all.filter(it => it.status === 'ok' && it.pick), check = all.filter(it => it.status !== 'ok' || !it.pick);
  const row = it => {
    const c = it.candidates.find(r => r.id === it.pick);
    return `<div class="imp-row" data-key="${esc(it.key)}${it.wl ? '#wl' : ''}">
      ${c ? `<span class="thumb">${posterHTML(c, 0, 'w185', 40)}</span>` : '<span class="thumb imp-none">?</span>'}
      <span class="rt"><small>${IL('lb')}: ${esc(it.name)}${it.year ? ` (${it.year})` : ''}${it.wl ? ` · ${IL('wlShort')}` : ''}</small>
        ${c ? `<b>${esc(c.title)}${c.year ? ` <i>${c.year}</i>` : ''}</b>${c.originalTitle !== c.title ? `<i>${esc(c.originalTitle)}</i>` : ''}` : `<b class="none">${IL(it.status === 'error' ? 'error' : 'notFound')}</b>`}</span>
      <span class="imp-acts">${it.candidates.length > 1 || !c ? `<button class="btn quiet" data-act="other">${IL('other')}</button>` : ''}
        ${c ? `<button class="btn quiet" data-act="skip">${it.skip ? IL('include') : IL('skip')}</button>` : `<span class="imp-skipped">${IL('willSkip')}</span>`}</span>
      <div class="imp-alts" hidden></div></div>`;
  };
  const count = () => all.filter(it => it.pick && !it.skip).length;
  impBody(m).innerHTML = `
    <div class="imp-stats">
      <div><b>${impNum(ok.length)}</b><span>${IL('matched')}</span></div>
      <div><b>${impNum(check.length)}</b><span>${IL('toCheck')}</span></div>
    </div>
    ${check.length ? `<h3 class="imp-h">${IL('checkTitle')}</h3><p class="note-s">${IL('checkHint')}</p><div class="imp-list">${check.map(row).join('')}</div>` : `<p class="note-s">${IL('allMatched')}</p>`}
    ${ok.length ? `<details class="imp-ok"><summary>${IL('showMatched', { n: ok.length })}</summary><div class="imp-list">${ok.map(row).join('')}</div></details>` : ''}
    <div class="m-actions"><button class="btn quiet" data-act="cancel">${esc(t('common.cancel'))}</button><button class="btn primary" data-act="apply"></button></div>`;
  const applyBtn = impBody(m).querySelector('[data-act=apply]');
  const label = () => { applyBtn.textContent = t('import.apply', { n: count() }); applyBtn.disabled = !count(); };
  label();
  const find = el => { const [key, wl] = el.closest('.imp-row').dataset.key.split('#'); return all.find(it => it.key === key && it.wl === (wl === 'wl')); };
  const redraw = (el, it) => { const fresh = document.createElement('div'); fresh.innerHTML = row(it); el.closest('.imp-row').replaceWith(fresh.firstElementChild); bind(); label(); };
  const bind = () => {
    impBody(m).querySelectorAll('.imp-row').forEach(r => {
      const it = find(r);
      const skipBtn = r.querySelector('[data-act=skip]');
      if(skipBtn) skipBtn.onclick = e => { it.skip = !it.skip; r.classList.toggle('skipped', !!it.skip); redraw(e.target, it); };
      r.classList.toggle('skipped', !!it.skip);
      const other = r.querySelector('[data-act=other]');
      if(other) other.onclick = () => openAlternatives(r, it, chosen => { it.pick = chosen.id; it.status = 'ok'; if(!it.candidates.some(c => c.id === chosen.id)) it.candidates.unshift(chosen); it.skip = false; redraw(r.firstElementChild, it); });
    });
  };
  bind();
  impBody(m).querySelector('[data-act=cancel]').onclick = () => closeModal();
  applyBtn.onclick = () => stepApply(m, all.filter(it => it.pick && !it.skip));
}

/** Other candidates for a film, and a search box for anything else. */
function openAlternatives(rowEl, it, onPick){
  const box = rowEl.querySelector('.imp-alts');
  box.hidden = !box.hidden;
  if(box.hidden) return;
  const draw = list => {
    box.querySelector('.imp-alt-list').innerHTML = list.length ? list.map(c => `<button class="res" data-id="${c.id}"><span class="thumb">${posterHTML(c, 0, 'w185', 40)}</span>
      <span class="rt"><b>${esc(c.title)}</b>${c.originalTitle !== c.title ? `<i>${esc(c.originalTitle)}</i>` : ''}<small>${c.year || ''}</small></span></button>`).join('')
      : `<p class="empty">${esc(t('add.noResults'))}</p>`;
    box.querySelectorAll('[data-id]').forEach(b => { b.onclick = () => onPick(list.find(c => c.id === +b.dataset.id)); });
  };
  box.innerHTML = `<input class="q imp-q" type="text" value="${esc(it.name)}" aria-label="${esc(t('add.searchLabel'))}"><div class="imp-alt-list"></div>`;
  draw(it.candidates.filter(c => c.id !== it.pick));
  const q = box.querySelector('input');
  let timer = 0;
  q.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try{ draw((await searchMovies(q.value, null, { raw: true })).slice(0, 6)); }catch(e){ draw([]); }
    }, 300);
  };
  q.focus();
}

/* ---------- 5. Place them ---------- */
async function stepApply(m, chosen){
  impBody(m).innerHTML = `<p class="imp-prog-t">${IL('fetching', { done: 0, total: chosen.length })}</p><div class="imp-bar"><i></i></div>`;
  const prog = key => (done, total) => {
    if(!m.isConnected) return;
    impBody(m).querySelector('.imp-prog-t').textContent = t('import.' + key, { done, total });
    impBody(m).querySelector('.imp-bar i').style.width = (done / total * 100) + '%';
  };
  /* Full details (runtime, cast, posters, genres…) for each chosen film. */
  const failed = [];
  await pool(chosen, async it => {
    try{ it.movie = await getMovie(it.pick); }catch(e){ failed.push(it); }
  }, prog('fetching'));
  const ready = chosen.filter(it => it.movie);
  const res = await applyImport(ready.filter(it => !it.wl), ready.filter(it => it.wl), prog('colors'));
  await saveNow();
  const years = [...res.years].sort();
  const goYear = years.includes(room.year) ? room.year : years[years.length - 1];
  if(goYear && goYear !== room.year) await switchYear(goYear); else renderRoom(room.year, 0);
  renderStack();
  if(!m.isConnected || !ui.modal) return;
  impBody(m).innerHTML = `
    <div class="imp-done">✓</div>
    <div class="imp-stats">
      <div><b>${impNum(res.books)}</b><span>${IL('newBooks')}</span></div>
      <div><b>${impNum(res.views)}</b><span>${IL('newViews')}</span></div>
      ${res.watchlist ? `<div><b>${impNum(res.watchlist)}</b><span>${IL('newWatchlist')}</span></div>` : ''}
    </div>
    ${years.length ? `<p class="note-s">${IL('doneYears', { years: years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : years[0] })}</p>` : ''}
    ${res.skipped ? `<p class="note-s">${IL('doneSkipped', { n: res.skipped })}</p>` : ''}
    ${failed.length ? `<p class="imp-err">${IL('doneFailed', { n: failed.length })}</p>` : ''}
    <div class="m-actions"><button class="btn primary" data-act="close">${IL('toShelf')}</button></div>`;
  impBody(m).querySelector('[data-act=close]').onclick = () => closeModal();
  toast(t('import.toast', { n: res.books }));
}
