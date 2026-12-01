/**
 * Carrying books: dragging a shelved book, or placing a new one ("Where should it go?").
 * While carried, the book lives in a fixed drag layer and follows the pointer; the shelf under
 * the pointer previews where it would land. Holding it at a screen edge walks the camera.
 */
import { bayEls, bookEls, cam, dur, films, room, state, ui } from '../core/state.js';
import { $, EASE_POS, clamp, fadeOut } from '../core/util.js';
import { TEMPLATES } from '../data/sample.js';
import { scheduleSave } from '../db/store.js';
import { t } from '../i18n/index.js';
import { BAYS, ROMAN, SHELF_U, U2PX, bayOfRow, caseOfRow, inYear, prep, wU } from '../library/books.js';
import { runSearch, srch } from '../search/search.js';
import { applyCam, chromeBottom, hideTag, pannable, zoomTo } from './camera.js';
import { firstFit, hitRow, layoutRow, solve } from './layout.js';
import { bkLayer, createBookEl, ensureCase, pruneCases } from './room.js';
import { toast } from '../ui/toast.js';

const DRAG_THRESHOLD = 5, TILT = 'rotate(-2.5deg)', LONG_PRESS = 380;

/**
 * A pointer went down on a book. With a mouse, moving it starts a drag. On a touch screen a moving
 * finger scrolls the shelves (shelf/touch.js), so a book is picked up by holding it for a moment first.
 */
export function onBookDown(e, i){
  if(e.button !== 0 || state.open || state.busy || ui.carry || state.camMoving) return;
  ui.suppressClick = false;
  const touch = e.pointerType !== 'mouse';
  ui.pending = { i, x: e.clientX, y: e.clientY, touch, armed: !touch };
  if(touch){
    const p = ui.pending;
    p.timer = setTimeout(() => {
      if(ui.pending !== p) return;
      p.armed = true;
      ui.suppressClick = true;                 // letting go now must not open the book
      if(navigator.vibrate) navigator.vibrate(12);
      bookEls[i].classList.add('lifted');
    }, LONG_PRESS);
  }
}

/** Forget a pending press (moved away, scrolled, or let go). */
export function clearPending(){
  const p = ui.pending;
  if(!p) return;
  clearTimeout(p.timer);
  if(bookEls[p.i]) bookEls[p.i].classList.remove('lifted');
  ui.pending = null;
}

function startDrag(p, e){
  const i = p.i, f = films[i], el = bookEls[i];
  el.classList.remove('lifted');
  const r = el.getBoundingClientRect();
  ui.suppressClick = true;
  hideTag();
  ui.carry = { i, el, adding: false, from: { ...f.place }, gx: (p.x - r.left) / ui.scale, gy: (p.y - r.top) / ui.scale, lastRow: null, pv: null };
  f.carried = true; f.lean = 0;
  el.firstElementChild.style.transform = '';
  el.style.transition = 'none'; el.classList.add('dragging'); el.style.left = '0px';
  $('#dragLayer').appendChild(el);
  document.body.classList.add('carrying');
  layoutRow(ui.carry.from.row);
  moveCarry(e.clientX, e.clientY);
}

/** A newly added film: create its book in the drag layer and start "Where should it go?". */
export function addNewBook(entry, view, spineName){
  const f = { ...structuredClone(entry), views: [view], spineName, template: TEMPLATES[Math.abs(entry.id) % 4], posterIdx: 0, colorMode: 'auto' };
  films.push(f);
  prep(f);
  f.place = null; f.carried = true;
  const i = films.length - 1, el = createBookEl(i, $('#dragLayer'));
  el.style.transition = 'none'; el.classList.add('dragging'); el.style.left = '0px';
  ui.carry = { i, el, adding: true, from: null, gx: f.T / 2, gy: f.H * .3, lastRow: null, pv: null };
  document.body.classList.add('carrying', 'adding');
  moveCarry(ui.pointer.x, ui.pointer.y);
  el.animate([{ opacity: 0, transform: el.style.transform + ' translateY(30px)' }, { opacity: 1, transform: el.style.transform }],
    { duration: dur(320), easing: 'cubic-bezier(.2,.7,.2,1)' });
}

export function moveCarry(cx, cy){
  const c = ui.carry;
  c.cx = cx; c.cy = cy;
  c.el.style.transformOrigin = `${c.gx}px ${c.gy}px`;
  c.el.style.transform = `translate(${cx - c.gx}px,${cy - c.gy}px) scale(${ui.scale}) ${TILT}`;
  checkEdge(cx, cy);
  if(state.camMoving || c.moving) return;
  const f = films[c.i], w = wU(f), hit = hitRow(cx, cy);
  if(c.lastRow !== null && (!hit || hit.r !== c.lastRow)){ const lr = c.lastRow; c.lastRow = null; c.pv = null; layoutRow(lr); }
  if(!hit) return;
  const desired = hit.xU - c.gx / U2PX, sol = solve(hit.r, desired, w);
  const pv = sol.valid ? { moves: sol.moves, ghost: { x: sol.x, w, H: f.H } }
                       : { ghost: { x: clamp(desired, 0, SHELF_U - w), w, H: f.H, bad: true } };
  c.lastRow = hit.r;
  c.pv = { ...pv, row: hit.r, valid: sol.valid, x: sol.x };
  layoutRow(hit.r, pv);
}

export function dropCarry(){
  const c = ui.carry;
  if(!c) return;
  if(c.pv && c.pv.valid){
    for(const [uid, x] of c.pv.moves){
      const q = films.find(o => o.uid === uid);
      if(q && q.place && q.place.row === c.pv.row) q.place.x = x;
    }
    land(c, { row: c.pv.row, x: c.pv.x });
  } else if(!c.adding){
    if(c.pv) toast(t('carry.noRoomReturned'));
    land(c, c.from);
  }
}

/** Put the carried book on its shelf and fly it from the pointer into place. */
function land(c, target){
  const f = films[c.i], el = c.el;
  scheduleSave();
  const fromLeft = c.cx - c.gx * ui.scale, fromTop = c.cy - c.gy * ui.scale;
  f.place = { year: room.year, row: target.row, x: target.x };
  f.carried = false;
  ui.carry = null;
  clearEdge();
  document.body.classList.remove('carrying', 'adding');
  el.classList.remove('dragging'); el.style.transform = '';
  bkLayer(target.row).appendChild(el);
  el.style.left = target.x * U2PX + 'px';
  [target.row, c.from && c.from.row, c.lastRow]
    .filter((v, k, a) => v !== null && v !== undefined && a.indexOf(v) === k)
    .forEach(r => layoutRow(r));
  const to = el.getBoundingClientRect();
  const dx = (fromLeft - to.left) / ui.scale, dy = (fromTop - to.top) / ui.scale;
  el.classList.add('nohover');
  el.style.transformOrigin = `${c.gx}px ${c.gy}px`;
  el.animate([{ transform: `translate(${dx}px,${dy}px) ${TILT}` }, { transform: 'translate(0px,0px) rotate(0deg)' }],
    { duration: state.reduced ? 160 : dur(520), easing: EASE_POS }).finished
    .then(() => { el.style.transition = ''; el.style.transformOrigin = ''; }).catch(() => {});
  ui.lastCarryEnd = performance.now();
  setTimeout(pruneCases, dur(1000));
  if(srch.q) runSearch();
  if(cam.zoomed && bayOfRow(target.row) !== cam.bay) setTimeout(() => zoomTo(bayOfRow(target.row), target.row), dur(450));
  else if(!cam.zoomed && caseOfRow(target.row) !== cam.case){ cam.case = caseOfRow(target.row); setTimeout(() => applyCam(false), dur(450)); }
}

/** Esc / cancel: a dragged book returns home; a new book is discarded. */
export function cancelCarry(){
  const c = ui.carry;
  if(!c) return;
  if(!c.adding){ c.pv = null; dropCarry(); return; }
  const f = films[c.i];
  ui.carry = null;
  clearEdge();
  document.body.classList.remove('carrying', 'adding');
  if(c.lastRow !== null) layoutRow(c.lastRow);
  films.pop(); bookEls.pop();
  f.carried = false;
  ui.lastCarryEnd = performance.now();
  setTimeout(pruneCases, 300);
  fadeOut(c.el, 180).then(() => c.el.remove());
}

/** "First free spot": if it's in another bookcase/bay, walk the camera there first, then land. */
export function autoPlace(){
  const c = ui.carry;
  if(!c || c.moving) return;
  const spot = firstFit(wU(films[c.i]));
  if(c.lastRow !== null && c.lastRow !== spot.row){ const lr = c.lastRow; c.lastRow = null; c.pv = null; layoutRow(lr); }
  const sc = caseOfRow(spot.row), isNew = sc >= room.cases;
  if(isNew) ensureCase(sc);
  const visible = cam.zoomed ? bayOfRow(spot.row) === cam.bay : sc === cam.case;
  if(visible){ land(c, spot); return; }
  c.moving = true;
  if(cam.zoomed) zoomTo(bayOfRow(spot.row), spot.row);
  else { cam.case = sc; applyCam(false); }
  if(isNew) toast(t('carry.overflowOpened', { n: ROMAN[sc] }));
  setTimeout(() => {
    if(ui.carry === c){ c.cx = innerWidth / 2; c.cy = innerHeight * .45; land(c, spot); }
  }, dur(900));
}

/* ----- Screen edges: hold a carried book at an edge to walk to the next bookcase / bay ----- */

const EDGE_PX = 70, EDGE_WAIT = 550, EDGE_WALK_MS = 860;
const edge = { side: 0, timer: null, raf: 0, v: 0 };

function edgeTarget(side){
  if(cam.zoomed){
    const b = cam.bay + side;
    if(b < 0 || b >= bayEls.length) return null;
    const c = Math.floor(b / BAYS);
    return { bay: b, label: c !== cam.case ? t('carry.edgeCase', { n: ROMAN[c] }) : t('carry.edgeBay') };
  }
  const c = (cam.case || 0) + side;
  if(c < 0) return null;
  if(c >= room.cases){
    /* Right of the last bookcase: a new one can be opened by hand if the last one has books. */
    const lastHasBooks = inYear(room.year).some(f => !f.carried && caseOfRow(f.place.row) === room.cases - 1);
    return side > 0 && lastHasBooks ? { case: c, create: true, label: t('carry.edgeNewCase') } : null;
  }
  return { case: c, label: t('carry.edgeCase', { n: ROMAN[c] }) };
}

function showEdgeHint(side, label){
  const el = $(side < 0 ? '#edgeL' : '#edgeR');
  el.querySelector('span').textContent = label;
  el.classList.remove('armed');
  void el.offsetWidth;   // restart the fill animation
  el.classList.add('on', 'armed');
}

function hideEdgeHints(){
  document.querySelectorAll('.edge-hint').forEach(el => el.classList.remove('on', 'armed'));
}

function clearEdge(){
  clearTimeout(edge.timer);
  edge.timer = null; edge.side = 0; edge.v = 0;
  if(edge.raf){ cancelAnimationFrame(edge.raf); edge.raf = 0; }
  hideEdgeHints();
}

function checkEdge(cx, cy){
  verticalPan(cy);
  const side = cx < EDGE_PX ? -1 : cx > innerWidth - EDGE_PX ? 1 : 0;
  if(side === edge.side) return;
  clearTimeout(edge.timer);
  edge.timer = null;
  hideEdgeHints();
  edge.side = side;
  if(!side || state.camMoving) return;
  const target = edgeTarget(side);
  if(!target) return;
  showEdgeHint(side, target.label);
  edge.timer = setTimeout(() => { edge.timer = null; if(ui.carry && edge.side === side) walkEdge(target); }, dur(EDGE_WAIT));
}

function walkEdge(target){
  const c = ui.carry;
  hideEdgeHints();
  if(c.lastRow !== null){ const lr = c.lastRow; c.lastRow = null; c.pv = null; layoutRow(lr); }
  if(target.create){ ensureCase(target.case); toast(t('carry.caseOpened', { n: ROMAN[target.case] })); }
  if(target.bay !== undefined) zoomTo(target.bay);
  else { cam.case = target.case; applyCam(false); }
  /* Re-evaluate once the camera stops: still at the edge → keep walking. */
  setTimeout(() => { edge.side = 0; if(ui.carry === c) moveCarry(c.cx, c.cy); }, EDGE_WALK_MS);
}

/** A view taller than the screen (a zoomed bay, the tall bookcase): pan while holding the book near the top/bottom edge. */
function verticalPan(cy){
  let dir = 0;
  if(!state.camMoving && pannable()){
    const top = chromeBottom();
    dir = cy < top + 40 ? 1 : cy > innerHeight - 60 ? -1 : 0;
  }
  edge.v = dir;
  if(dir && !edge.raf){
    const step = () => {
      if(!ui.carry || !edge.v){ edge.raf = 0; return; }
      cam.y += edge.v * 10;
      applyCam(true);
      moveCarry(ui.carry.cx, ui.carry.cy);
      edge.raf = requestAnimationFrame(step);
    };
    edge.raf = requestAnimationFrame(step);
  }
}

/** Window-level pointer handling for dragging and for "Where should it go?" placement. */
export function initCarry(){
  addEventListener('pointermove', e => {
    const p = ui.pending;
    if(p && !ui.carry && Math.hypot(e.clientX - p.x, e.clientY - p.y) > DRAG_THRESHOLD){
      if(p.armed){ clearTimeout(p.timer); ui.pending = null; startDrag(p, e); }
      else if(p.touch) clearPending();         // a moving finger before the hold: it's a scroll
    }
    if(ui.carry) moveCarry(e.clientX, e.clientY);
  });
  addEventListener('pointerup', () => { clearPending(); if(ui.carry && !ui.carry.adding) dropCarry(); });
  addEventListener('pointercancel', () => { clearPending(); if(ui.carry && !ui.carry.adding) cancelCarry(); });
  /* While placing a new book, a click on a shelf puts it there. */
  addEventListener('pointerdown', e => {
    if(!ui.carry || !ui.carry.adding) return;
    if(e.target.closest('.banner, .corner')) return;
    e.stopPropagation(); e.preventDefault();
    moveCarry(e.clientX, e.clientY);
    if(ui.carry.pv && ui.carry.pv.valid){ ui.suppressClick = true; dropCarry(); }
    else if(ui.carry.pv) toast(t('shelf.noRoom'));
  }, true);
}
