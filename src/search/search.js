/**
 * Library search: matching books glow on the shelf while the rest dim; the result list shows this
 * room first, then other years. Choosing a result walks (or changes rooms) to the book.
 */
import { bookEls, cam, dur, films, room, state, ui } from '../core/state.js';
import { $, esc, matchScore, norm } from '../core/util.js';
import { t } from '../i18n/index.js';
import { ROMAN, ROWS, SHELVES, bayOfRow, caseOfRow, shownName } from '../library/books.js';
import { pulseBook, zoomTo } from '../shelf/camera.js';
import { posterHTML } from '../shelf/poster.js';
import { casesOf, switchYear } from '../years/years.js';

export const srch = { q: '', results: [], sel: 0, timer: 0 };

const BAY_KEYS = ['search.bayLeft', 'search.bayMiddle', 'search.bayRight'];

/** "II. bookcase · middle bay, 2nd shelf" */
function whereIs(f){
  const r = f.place.row, c = caseOfRow(r), local = r % ROWS, b = Math.floor(local / SHELVES), sh = local % SHELVES;
  const where = t('search.position', { bay: t(BAY_KEYS[b]), shelf: sh + 1 });
  return casesOf(f.place.year) > 1 ? `${t('years.caseN', { n: ROMAN[c] })} · ${where}` : where;
}

/** Title matches (localized, original, spine title) rank above cast, cast above notes. This room first, then newest years. */
function searchLibrary(raw){
  const q = norm(raw);
  if(!q) return [];
  return films.map((f, i) => ({ f, i })).filter(o => !o.f.deleted && o.f.place && !o.f.carried).map(o => {
    const f = o.f;
    const title = Math.max(matchScore(f.title, q), matchScore(f.originalTitle, q), f.englishTitle ? matchScore(f.englishTitle, q) : 0, f.spineTitle ? matchScore(f.spineTitle, q) : 0);
    const actor = !title && f.cast.find(a => matchScore(a, q) > 0);
    /* Notes match at word starts: "bus" finds "bus stop" but "us" does not. */
    const note = !title && !actor && q.length >= 3 && f.views.some(v => {
      const n = norm(v.note || '');
      return q.includes(' ') ? n.includes(q) : n.split(' ').some(w => w.startsWith(q));
    });
    return { ...o, s: title || (actor ? 30 : note ? 10 : 0), why: actor ? t('search.byActor', { name: actor }) : note ? t('search.inNote') : '' };
  }).filter(r => r.s > 0).sort((a, b) =>
    (b.f.place.year === room.year) - (a.f.place.year === room.year) || b.f.place.year - a.f.place.year ||
    b.s - a.s || a.f.place.row - b.f.place.row || a.f.place.x - b.f.place.x);
}

function applySearchHighlight(){
  const on = !!srch.q;
  $('#strip').classList.toggle('searching', on);
  const hit = new Set(srch.results.map(r => r.i));
  bookEls.forEach((el, i) => { if(el) el.classList.toggle('match', on && hit.has(i)); });
}

/** Re-run the current query (also after books move, change or the room changes). */
export function runSearch(){
  const v = $('#sq').value;
  srch.q = v.trim();
  srch.results = searchLibrary(v);
  srch.sel = 0;
  const here = srch.results.filter(r => r.f.place.year === room.year).length, other = srch.results.length - here;
  $('#sc').textContent = !srch.q ? '' : !srch.results.length ? t('search.none')
    : other ? `${t('search.here', { n: here })} · ${t('search.otherYears', { n: other })}` : t('search.here', { n: here });
  $('#sx').hidden = !v;
  applySearchHighlight();
  drawResults();
}

function drawResults(){
  const box = $('#sres');
  $('#search').classList.toggle('open', !!srch.q && document.activeElement === $('#sq'));
  if(!srch.q){ box.innerHTML = ''; return; }
  if(!srch.results.length){ box.innerHTML = `<div class="sempty">${esc(t('search.empty'))}</div>`; return; }
  let html = '', group = null;
  srch.results.forEach((r, k) => {
    const y = r.f.place.year, g = y === room.year ? t('search.thisRoom', { year: y }) : String(y);
    if(g !== group){ html += `<div class="sgrp">${esc(g)}</div>`; group = g; }
    html += `<button class="sr${k === srch.sel ? ' on' : ''}" data-k="${k}" role="option">
      <span class="thumb">${posterHTML(r.f, undefined, 'w185', 40)}</span>
      <span class="st"><b>${esc(shownName(r.f))}</b><small>${r.why ? `<em>${esc(r.why)}</em> · ` : ''}${esc(whereIs(r.f))}</small></span>
      ${y !== room.year ? `<span class="yb">${y}</span>` : ''}</button>`;
  });
  box.innerHTML = html;
  box.querySelectorAll('.sr').forEach(b => {
    b.addEventListener('pointerdown', e => e.preventDefault());   // keep focus in the input while clicking
    b.onclick = () => goToResult(+b.dataset.k);
  });
  const on = box.querySelector('.sr.on');
  if(on) on.scrollIntoView({ block: 'nearest' });
}

/** Go to a result: change rooms if needed, zoom into its bay, pulse the book. */
async function goToResult(k){
  const r = srch.results[k];
  if(!r || state.busy || ui.carry || state.open) return;
  $('#sq').blur();
  $('#search').classList.remove('open');
  const f = r.f;
  if(f.place.year !== room.year) await switchYear(f.place.year, { caseIdx: caseOfRow(f.place.row) });
  const b = bayOfRow(f.place.row);
  if(!cam.zoomed || cam.bay !== b) zoomTo(b, f.place.row);
  setTimeout(() => pulseBook(r.i), dur(850));
}

function clearSearch(){
  $('#sq').value = '';
  runSearch();
  $('#sq').blur();
}

export function initSearch(){
  const inp = $('#sq');
  inp.addEventListener('input', () => { clearTimeout(srch.timer); srch.timer = setTimeout(runSearch, 60); });
  inp.addEventListener('focus', drawResults);
  inp.addEventListener('blur', () => setTimeout(() => $('#search').classList.remove('open'), 120));
  inp.addEventListener('keydown', e => {
    if(e.key === 'ArrowDown'){ e.preventDefault(); srch.sel = Math.min(srch.sel + 1, srch.results.length - 1); drawResults(); }
    else if(e.key === 'ArrowUp'){ e.preventDefault(); srch.sel = Math.max(srch.sel - 1, 0); drawResults(); }
    else if(e.key === 'Enter'){ e.preventDefault(); if(srch.results.length) goToResult(srch.sel); }
    else if(e.key === 'Escape'){ e.preventDefault(); if(inp.value) clearSearch(); else inp.blur(); }
  });
  $('#sx').addEventListener('click', clearSearch);
}
