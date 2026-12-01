/**
 * The room: one year's bookcases side by side, built as DOM.
 * Each bookcase is the artwork (img/bookcase.webp) with invisible bay and shelf boxes laid over its
 * compartments (positions from shelf/rig.js). Rows and bays are numbered continuously across the room.
 */
import { bayEls, bookEls, cam, caseEls, films, room, rowEls, state, ui } from '../core/state.js';
import { $, clamp, esc, mk } from '../core/util.js';
import { SAMPLE_BOOKS } from '../data/sample.js';
import { requestOpen } from '../detail/book3d.js';
import { t } from '../i18n/index.js';
import { BAYS, GAP, ROMAN, ROWS, SHELF_U, SHELVES, U2PX, caseOfRow, inYear, prep, shownName, wU } from '../library/books.js';
import { runSearch, srch } from '../search/search.js';
import { applyCam, hideTag, showTag, zoomTo } from './camera.js';
import { onBookDown } from './carry.js';
import { layoutRow, tidy } from './layout.js';
import { CASE_ART } from './rig.js';
import { fitTitle, spineHTML } from './spine.js';
import { openYearMenu, updateNav } from '../years/years.js';
import { renderStack } from '../watchlist/watchlist.js';

/** Artwork pixels → design pixels: the narrowest compartment is exactly one shelf (SHELF_U units) wide. */
export const ART_SCALE = SHELF_U * U2PX / Math.min(...CASE_ART.bays.map(([l, r]) => r - l));
const px = v => (v * ART_SCALE).toFixed(1) + 'px';

/** Brightness of the picture's light at position xU (shelf units) on row r, sampled from the artwork. */
export function lightAt(r, xU){
  const local = r % ROWS, profile = CASE_ART.light[`${Math.floor(local / SHELVES)}:${local % SHELVES}`];
  if(!profile) return 1;
  const p = clamp(xU / SHELF_U, 0, 1) * (profile.length - 1), i = Math.floor(p), k = p - i;
  return +(profile[i] * (1 - k) + (profile[Math.min(i + 1, profile.length - 1)] * k)).toFixed(3);
}

/** "Your shelves are empty" card, while the whole library is empty and nothing is being placed. */
export function updateEmptyHint(){
  const el = $('#emptyHint');
  if(el) el.hidden = !!ui.carry || films.some(f => !f.deleted && (f.place || f.carried));
}

const SORT_ORDERS = ['tidy', 'date', 'rating', 'title', 'color'];

/** The shelf's "Arrange" menu: close the gaps, or sort the shelf by date, rating, title or colour. */
function openSortMenu(btn, r){
  closeSortMenu();
  const menu = mk(`<div class="sort-menu" role="menu">${SORT_ORDERS.map(k =>
    `<button type="button" role="menuitem" data-k="${k}">${esc(t('sort.' + k))}</button>`).join('')}</div>`);
  document.body.appendChild(menu);
  const b = btn.getBoundingClientRect();
  menu.style.left = clamp(b.right - menu.offsetWidth, 8, innerWidth - menu.offsetWidth - 8) + 'px';
  menu.style.top = clamp(b.bottom + 6, 8, innerHeight - menu.offsetHeight - 8) + 'px';
  menu.addEventListener('click', e => {
    const k = e.target.closest('[data-k]');
    if(!k) return;
    closeSortMenu();
    tidy(r, k.dataset.k);
  });
  const away = e => { if(!menu.contains(e.target) && e.target !== btn) closeSortMenu(); };
  const esc_ = e => { if(e.key === 'Escape'){ e.stopPropagation(); closeSortMenu(); } };
  menu._off = () => { removeEventListener('pointerdown', away, true); removeEventListener('keydown', esc_, true); };
  addEventListener('pointerdown', away, true);
  addEventListener('keydown', esc_, true);
  menu.querySelector('button').focus();
}

export function closeSortMenu(){
  const m = document.querySelector('.sort-menu');
  if(m){ m._off(); m.remove(); }
}

/** The books layer of a shelf row. */
export const bkLayer = r => rowEls[r].querySelector('.bk');

const plateLabel = c => `${room.year}${room.cases > 1 ? ' · ' + ROMAN[c] : ''}`;

/** Create the shelf element for films[i] (on its row, or in `parent`, e.g. the drag layer). */
export function createBookEl(i, parent){
  const f = films[i];
  const b = mk(`<button class="book" type="button" aria-label="${esc(shownName(f))}, ${f.year}" style="--T:${f.T};--H:${f.H}"><div class="lean">${spineHTML(f, 1)}</div></button>`);
  (parent || bkLayer(f.place.row)).appendChild(b);
  if(f.place) b.style.left = f.place.x * U2PX + 'px';
  bookEls[i] = b;
  f.fit = fitTitle(b.querySelector('.sp-title'), f);
  b.addEventListener('pointerdown', e => onBookDown(e, i));
  b.addEventListener('click', () => { if(ui.suppressClick){ ui.suppressClick = false; return; } requestOpen(i); });
  b.addEventListener('pointerleave', () => { b.classList.remove('nohover'); hideTag(); });
  b.addEventListener('pointerenter', e => { if(e.pointerType === 'mouse') showTag(i); });
  return b;
}

/** Narrow or portrait screens get a tall bookcase: the three bays stacked on top of each other. */
export const wantTall = () => innerWidth < 720 || innerWidth < innerHeight * .8;

/**
 * How the bookcase is assembled from the artwork, in artwork pixels. Each slice copies the source
 * rectangle s = [x, y, w, h] to the destination d. The wide bookcase is the picture as it is; the
 * tall one repeats "outer left column + one compartment + outer right column" per bay, with the
 * cornice (and its crest) on top and the plinth (with the plate) at the bottom.
 */
export function casePlan(tall){
  const A = CASE_ART;
  if(!tall) return {
    w: A.width, h: A.height, slices: [{ s: [0, 0, A.width, A.height], d: [0, 0, A.width, A.height] }],
    bays: A.bays.map(([l, r]) => [l, A.ceilings[0], r - l]), plate: A.plate,
  };
  const colL = A.bays[0][0], colR = A.width - A.bays[2][1], R = A.bays[2][1];
  const IW = Math.max(...A.bays.map(([l, r]) => r - l));
  const TOP = 100, BOT = A.floors[SHELVES - 1], SH = BOT - TOP, FOOT = A.height - BOT;   // TOP: the frieze below the cornice
  const [l1, r1] = A.bays[1];
  const band = (sy, sh, dy, [l, r]) => [
    { s: [0, sy, colL, sh], d: [0, dy, colL, sh] },
    { s: [l, sy, r - l, sh], d: [colL, dy, IW, sh] },
    { s: [R, sy, colR, sh], d: [colL + IW, dy, colR, sh] },
  ];
  const slices = band(0, TOP, 0, [l1, r1]);
  A.bays.forEach((bay, b) => slices.push(...band(TOP, SH, TOP + b * SH, bay)));
  slices.push(...band(BOT, FOOT, TOP + BAYS * SH, [l1, r1]));
  return {
    w: colL + IW + colR, h: TOP + BAYS * SH + FOOT, slices,
    bays: A.bays.map((_, b) => [colL, TOP + b * SH + (A.ceilings[0] - TOP), IW]),
    plate: [colL + IW / 2, TOP + BAYS * SH + (A.plate[1] - BOT)],
  };
}

/** One slice of the artwork as a div: the background is scaled so that s lands exactly on d. */
function sliceHTML({ s: [sx, sy, sw, sh], d: [dx, dy, dw, dh] }){
  const kx = dw / sw * ART_SCALE, ky = dh / sh * ART_SCALE, A = CASE_ART;
  /* One extra pixel to the right and bottom hides hairline seams between slices. */
  return `<div class="slice" data-s="${sx},${sy},${sw},${sh}" style="left:${px(dx)};top:${px(dy)};width:calc(${px(dw)} + 1px);height:calc(${px(dh)} + 1px);`
    + `background-size:${(A.width * kx).toFixed(1)}px ${(A.height * ky).toFixed(1)}px;background-position:${(-sx * kx).toFixed(1)}px ${(-sy * ky).toFixed(1)}px"></div>`;
}

export function buildCase(c){
  const A = CASE_ART, P = casePlan(cam.tall);
  const el = mk(`<div class="case${cam.tall ? ' tall' : ''}" data-case="${c}" style="width:${px(P.w)};height:${px(P.h)}">
    <div class="case-year" aria-hidden="true">${plateLabel(c)}</div>
    <div class="case-art" style="--art:url(${new URL(A.src, document.baseURI).href})">${P.slices.map(sliceHTML).join('')}</div>
    <button class="plate" style="left:${px(P.plate[0])};top:${px(P.plate[1])}" title="${esc(t('shelf.chooseYear'))}">${plateLabel(c)}</button></div>`);
  el.querySelector('.plate').addEventListener('click', e => { e.stopPropagation(); openYearMenu(); });
  for(let b = 0; b < BAYS; b++){
    const gb = c * BAYS + b, [left, top, width] = P.bays[b];
    const bay = mk(`<div class="bay" style="left:${px(left)};top:${px(top)};width:${px(width)};height:${px(A.floors[SHELVES - 1] - A.ceilings[0])}"></div>`);
    /* Rows are exactly one shelf wide, centred in the compartment. */
    const inset = (width * ART_SCALE - SHELF_U * U2PX) / 2;
    for(let sh = 0; sh < SHELVES; sh++){
      const r = c * ROWS + b * SHELVES + sh;
      const row = mk(`<div class="row" data-row="${r}" style="left:${inset.toFixed(1)}px;width:${SHELF_U * U2PX}px;top:${px(A.ceilings[sh] - A.ceilings[0])};height:${px(A.floors[sh] - A.ceilings[sh])}">
        <div class="ends"></div><div class="bk"></div>
        <button class="tidy" type="button" aria-haspopup="menu" title="${esc(t('shelf.tidyHint'))}">⟵ ${esc(t('shelf.tidy'))}</button></div>`);
      row.querySelector('.tidy').addEventListener('click', e => { e.stopPropagation(); openSortMenu(e.currentTarget, r); });
      bay.appendChild(row);
      rowEls[r] = row;
    }
    el.appendChild(bay);
    bayEls[gb] = bay;
    bay.addEventListener('click', e => {
      if(e.target.closest('.book, .tidy') || ui.carry || state.open || performance.now() - ui.lastCarryEnd < 350) return;
      if(!cam.zoomed || cam.bay !== gb) zoomTo(gb);
    });
  }
  $('#strip').appendChild(el);
  caseEls[c] = el;
  return el;
}

export function relabelPlates(){
  caseEls.forEach((el, c) => { el.querySelector('.plate').textContent = el.querySelector('.case-year').textContent = plateLabel(c); });
}

/** Remove trailing empty bookcases (unless the camera is looking at one). */
export function pruneCases(){
  let changed = false;
  while(room.cases > 1 && !ui.carry && !inYear(room.year).some(f => caseOfRow(f.place.row) === room.cases - 1) && (cam.case || 0) < room.cases - 1){
    const c = room.cases - 1;
    caseEls[c].remove(); caseEls.length = c;
    rowEls.length = c * ROWS; bayEls.length = c * BAYS;
    room.cases--; changed = true;
  }
  if(changed){ relabelPlates(); updateNav(); }
}

/** Open overflow bookcases up to index c without rebuilding the room. */
export function ensureCase(c){
  while(room.cases <= c){ room.cases++; buildCase(room.cases - 1); }
  relabelPlates();
}

/** Build the room for a year and look at bookcase caseIdx. */
export function renderRoom(year, caseIdx = 0){
  room.year = year;
  cam.tall = wantTall();
  const used = inYear(year).map(f => caseOfRow(f.place.row));
  room.cases = Math.max(1, used.length ? Math.max(...used) + 1 : 1);
  $('#strip').innerHTML = '';
  rowEls.length = 0; bayEls.length = 0; bookEls.length = 0; caseEls.length = 0;
  for(let c = 0; c < room.cases; c++) buildCase(c);
  films.forEach((f, i) => { if(!f.deleted && f.place && f.place.year === year) createBookEl(i); });
  for(let r = 0; r < rowEls.length; r++) layoutRow(r);
  /* A detail view can stay open while the room changes behind it (a book moved to another year). */
  if(state.open){
    const el = bookEls[state.open.i];
    if(el){ el.style.visibility = 'hidden'; state.open.c.g.el = el; }
  }
  if(srch.q) runSearch();
  updateEmptyHint();
  cam.zoomed = false;
  cam.y = Infinity;                  // the tall bookcase starts at its top
  document.body.classList.toggle('tall', cam.tall);
  cam.case = clamp(caseIdx, 0, room.cases - 1);
  renderStack();
  applyCam(true);
}

/** First launch: copy the sample books onto their starting shelves. */
export function seedPlaces(){
  const cursor = {};
  SAMPLE_BOOKS.forEach(sample => {
    const f = structuredClone(sample);
    const { year, row, x: spec } = f.seed;
    delete f.seed;
    prep(f);
    const key = year + ':' + row;
    const x = spec === '+' ? cursor[key] : spec === 'wall' ? SHELF_U - wU(f) - 45 : spec;
    f.place = { year, row, x };
    cursor[key] = x + wU(f) + GAP;
    films.push(f);
  });
}
