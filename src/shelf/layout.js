/**
 * Shelf layout: free positioning, leaning books, bookends and the placement solver.
 */
import { bookEls, dur, films, room, rowEls, ui } from '../core/state.js';
import { clamp, mk } from '../core/util.js';
import { scheduleSave } from '../db/store.js';
import { getLocale, t } from '../i18n/index.js';
import { GAP, MAX_LEAN, PLATE, ROWS, SHELF_U, SNAP, TOUCH, U2PX, caseOfRow, inRow, inYear, shownName, wU } from '../library/books.js';
import { bkLayer, lightAt, updateEmptyHint } from './room.js';

/**
 * Lean angle (degrees) for a book of height H leaning across a gap of gpx pixels
 * onto a neighbour of height nbH (Infinity = the wall). null = too steep, use a bookend.
 */
function leanAngle(gpx, H, nbH){
  if(nbH >= H){ const s = gpx / H; return s > Math.sin(MAX_LEAN) ? null : Math.asin(s) * 180 / Math.PI; }
  const tan = gpx / nbH;
  return tan > Math.tan(MAX_LEAN) ? null : Math.atan(tan) * 180 / Math.PI;
}

/**
 * Decide which books lean and where bookends go.
 * Touching books form clusters. For every gap between clusters (or a cluster and a wall):
 *   pass 1 – a small gap: the end book of the smaller cluster leans across it. It may only lean
 *            onto the wall or onto an upright book; a book leaned upon must stay upright.
 *   pass 2 – unsupported ends get a brass bookend. A single book that leans the other way needs none.
 */
export function computeRow(items){
  const clusters = [];
  for(const it of items){
    const c = clusters[clusters.length - 1];
    if(c && it.x - c.end <= TOUCH){ c.items.push(it); c.end = Math.max(c.end, it.x + it.w); }
    else clusters.push({ items: [it], start: it.x, end: it.x + it.w });
  }
  const lean = new Map(), ends = [], unsupported = [], anchored = new Set();
  const canLean = it => !it.fixed && !lean.has(it.id) && !anchored.has(it.id);
  for(let k = 0; k <= clusters.length; k++){
    const A = clusters[k - 1] || null, B = clusters[k] || null;
    if(!A && !B) break;
    const g = (B ? B.start : SHELF_U) - (A ? A.end : 0);
    if(g <= TOUCH) continue;
    const aEnd = A && A.items[A.items.length - 1], bEnd = B && B.items[0];
    const cands = [];
    if(aEnd && canLean(aEnd) && (!bEnd || !lean.has(bEnd.id))) cands.push({ it: aEnd, dir: 1, target: bEnd, nbH: bEnd ? bEnd.H : Infinity, sz: A.items.length });
    if(bEnd && canLean(bEnd) && (!aEnd || !lean.has(aEnd.id))) cands.push({ it: bEnd, dir: -1, target: aEnd, nbH: aEnd ? aEnd.H : Infinity, sz: B.items.length });
    cands.sort((p, q) => p.sz - q.sz || q.dir - p.dir);
    let leaned = false;
    for(const c of cands){
      const a = leanAngle(g * U2PX, c.it.H, c.nbH);
      if(a !== null){ lean.set(c.it.id, a * c.dir); if(c.target) anchored.add(c.target.id); leaned = true; break; }
    }
    if(!leaned) unsupported.push({ A, B, aEnd, bEnd, g });
  }
  const leansAway = (C, it, dir) => C.items.length === 1 && (lean.get(it.id) || 0) * dir > 0;
  for(const { A, B, aEnd, bEnd, g } of unsupported){
    const needA = A && !leansAway(A, aEnd, -1), needB = B && !leansAway(B, bEnd, 1);
    const space = g - 2;
    if(needA && space >= PLATE) ends.push({ key: `${aEnd.id}:r`, x: A.end + GAP, side: 'r' });
    if(needB && space >= (needA ? 2 * PLATE : PLATE)) ends.push({ key: `${bEnd.id}:l`, x: B.start - GAP - PLATE, side: 'l' });
  }
  return { lean, ends };
}

/**
 * Safety net: books on a shelf never overlap or cross a wall. If they somehow do,
 * spread them apart keeping their order. Returns true if anything moved.
 */
export function resolveOverlaps(r, year = room.year){
  const items = inRow(r, year).sort((a, b) => a.place.x - b.place.x || (a.uid < b.uid ? -1 : 1));
  let fixed = false, cur = 0;
  for(const f of items){
    if(f.place.x < cur - .01){ f.place.x = cur; fixed = true; }
    cur = f.place.x + wU(f) + GAP;
  }
  /* Pushed past the right wall: walk back from the right. */
  let end = SHELF_U;
  for(let k = items.length - 1; k >= 0; k--){
    const f = items[k], w = wU(f);
    if(f.place.x + w > end + .01){ f.place.x = end - w; fixed = true; }
    end = f.place.x - GAP;
  }
  if(items.length && items[0].place.x < -.01){
    let c2 = 0;
    items.forEach(f => { f.place.x = c2; c2 += wU(f) + GAP; });
    fixed = true;
  }
  return fixed;
}

/** Check every shelf of every year (run on load). */
export function repairAll(){
  const keys = new Set(films.filter(f => !f.deleted && f.place).map(f => f.place.year + ':' + f.place.row));
  let fixed = false;
  keys.forEach(k => { const [y, r] = k.split(':').map(Number); if(resolveOverlaps(r, y)) fixed = true; });
  if(fixed) console.warn('[layout] repaired overlapping books');
  return fixed;
}

/**
 * Position the books of a row, apply leans and bookends.
 * pv (preview while carrying a book): { moves: Map(uid → x), ghost: { x, w, H, bad } }.
 */
export function layoutRow(r, pv){
  if(!pv && resolveOverlaps(r)) scheduleSave();
  const items = inRow(r).map(f => ({ id: f.uid, f, H: f.H, w: wU(f), fixed: !!f.held,
    x: pv && pv.moves && pv.moves.has(f.uid) ? pv.moves.get(f.uid) : f.place.x }));
  if(pv && pv.ghost && !pv.ghost.bad) items.push({ id: 'ghost', x: pv.ghost.x, w: pv.ghost.w, H: pv.ghost.H, fixed: true });
  items.sort((a, b) => a.x - b.x);
  const { lean, ends } = computeRow(items);
  for(const it of items){
    if(!it.f) continue;
    const el = bookEls[films.indexOf(it.f)], ln = el.firstElementChild, a = lean.get(it.id) || 0;
    el.style.left = it.x * U2PX + 'px';
    el.style.setProperty('--lit', lightAt(r, it.x + it.w / 2));
    ln.style.transformOrigin = a > 0 ? '100% 100%' : a < 0 ? '0% 100%' : '50% 100%';
    ln.style.transform = a ? `rotate(${a.toFixed(2)}deg)` : '';
    it.f.lean = a;
  }
  let gh = rowEls[r].querySelector('.ghost');
  if(pv && pv.ghost){
    if(!gh){ gh = mk('<div class="ghost"></div>'); bkLayer(r).appendChild(gh); }
    gh.classList.toggle('bad', !!pv.ghost.bad);
    gh.dataset.label = t('shelf.noRoom');
    Object.assign(gh.style, { left: pv.ghost.x * U2PX + 'px', width: pv.ghost.w * U2PX + 'px', height: pv.ghost.H + 'px' });
  } else if(gh) gh.remove();
  rowEls[r].classList.toggle('has-books', inRow(r).length > 0);
  renderEnds(r, ends);
  updateEmptyHint();
}

/** Keyed bookends: existing ones glide to new positions, new ones drop in, stale ones fade out. */
function renderEnds(r, list){
  const layer = rowEls[r].querySelector('.ends'), seen = new Set();
  for(const e of list){
    seen.add(e.key);
    let el = [...layer.children].find(n => n.dataset.k === e.key);
    if(!el){
      el = mk(`<div class="bookend" data-k="${e.key}"><div class="be-base" style="left:${e.side === 'r' ? -23 : 0}px"></div><div class="be-plate"></div></div>`);
      el.style.left = e.x * U2PX + 'px';
      layer.appendChild(el);
      el.animate([{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: dur(300), easing: 'cubic-bezier(.2,.7,.2,1)' });
    } else {
      if(el.dataset.dying){ el.dataset.dying = ''; el.getAnimations().forEach(a => a.cancel()); }
      el.style.left = e.x * U2PX + 'px';
    }
  }
  [...layer.children].forEach(el => {
    if(seen.has(el.dataset.k) || el.dataset.dying) return;
    el.dataset.dying = '1';
    el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur(180), fill: 'forwards' }).finished
      .then(() => { if(el.dataset.dying === '1') el.remove(); }).catch(() => {});
  });
}

/**
 * Place a book of width w as close to `desired` as possible on row r, pushing neighbours
 * aside only as much as needed. Returns { valid, x, moves: Map(uid → x) }.
 */
export function solve(r, desired, w){
  const items = inRow(r).map(f => ({ f, x: f.place.x, w: wU(f) })).sort((a, b) => a.x - b.x);
  if(items.reduce((s, a) => s + a.w + GAP, 0) + w > SHELF_U) return { valid: false };
  let p = clamp(desired, 0, SHELF_U - w);
  const mid = p + w / 2;
  const left = items.filter(a => a.x + a.w / 2 < mid), right = items.filter(a => a.x + a.w / 2 >= mid);
  const chainR = p0 => {
    let cur = p0 + w + GAP; const out = [];
    for(const a of right){ const x = Math.max(a.x, cur); out.push(x); cur = x + a.w + GAP; }
    return { out, end: cur - GAP };
  };
  const chainL = p0 => {
    let cur = p0 - GAP; const out = [];
    for(let k = left.length - 1; k >= 0; k--){ const a = left[k], x = Math.min(a.x, cur - a.w); out[k] = x; cur = x - GAP; }
    return { out, start: cur + GAP };
  };
  let R = chainR(p);
  if(R.end > SHELF_U) p -= R.end - SHELF_U;
  let Lc = chainL(p);
  if(Lc.start < 0){ p -= Lc.start; Lc = chainL(p); }
  R = chainR(p);
  if(R.end > SHELF_U + .01) return { valid: false };
  /* Snap: dropped very close to a neighbour or the wall, rest against it. */
  const lEdge = left.length ? Lc.out[left.length - 1] + left[left.length - 1].w + GAP : 0;
  const rEdge = right.length ? R.out[0] - GAP : SHELF_U;
  const gL = p - lEdge, gR = rEdge - (p + w);
  if(gL > 0 && gL < SNAP && (gL <= gR || gR >= SNAP)) p = lEdge;
  else if(gR > 0 && gR < SNAP) p = rEdge - w;
  const moves = new Map();
  left.forEach((a, k) => moves.set(a.f.uid, Lc.out[k]));
  right.forEach((a, k) => moves.set(a.f.uid, R.out[k]));
  return { valid: true, x: p, moves };
}

/**
 * First free spot for width w in a year, bay by bay, bookcase by bookcase (library order).
 * If every bookcase is full the result is the first shelf of a new overflow bookcase.
 */
export function firstFit(w, year = room.year){
  const used = inYear(year).map(f => caseOfRow(f.place.row));
  const nCases = used.length ? Math.max(...used) + 1 : 1;
  for(let r = 0; r < (nCases + 1) * ROWS; r++){
    let cur = 0;
    for(const f of inRow(r, year).sort((a, b) => a.place.x - b.place.x)){
      if(cur + w + GAP <= f.place.x) return { row: r, x: cur };
      cur = f.place.x + wU(f) + GAP;
    }
    if(cur + w <= SHELF_U) return { row: r, x: cur };
  }
  return null;
}

/** Push every book on a shelf to the left, closing the gaps. */
/** Orders for arranging a shelf. 'tidy' keeps the current order and only closes the gaps. */
const lastView = f => f.views[f.views.length - 1];
const best = f => Math.max(...f.views.map(v => v.rating || 0));
/**
 * Colour order for a shelf: light neutrals (cream, white, light grey) on the left, then colour
 * families in rainbow order (yellow, orange, red, pink/purple, blue, teal, green), each from light
 * to dark, and dark neutrals (charcoal, black) at the right end.
 */
const HUE_FAMILIES = [[45, 70], [20, 45], [345, 20], [280, 345], [200, 280], [160, 200], [70, 160]];
function colorKey(f){
  const n = parseInt((f.color || '#000000').slice(1), 16), r = (n >> 16) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if(s < .14 || l < .1 || l > .9){
    return l >= .45 ? [0, -l] : [HUE_FAMILIES.length + 1, -l];   // neutrals: light at the start, dark at the end
  }
  const h = ((max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360;
  const fam = HUE_FAMILIES.findIndex(([from, to]) => (from < to ? h >= from && h < to : h >= from || h < to));
  return [1 + fam, -l];
}
const byColor = (a, b) => { const x = colorKey(a), y = colorKey(b); return x[0] - y[0] || x[1] - y[1]; };
export const SORTS = {
  tidy: (a, b) => a.place.x - b.place.x,
  date: (a, b) => lastView(a).date.localeCompare(lastView(b).date),
  rating: (a, b) => best(b) - best(a),
  title: (a, b) => shownName(a).localeCompare(shownName(b), getLocale(), { sensitivity: 'base' }),
  color: byColor,
};

/** Arrange a shelf: books side by side from the left, in the chosen order. */
export function tidy(r, order = 'tidy'){
  scheduleSave();
  let cur = 0;
  inRow(r).sort(SORTS[order] || SORTS.tidy).forEach(f => { f.place.x = cur; cur += wU(f) + GAP; });
  layoutRow(r);
}

/** The shelf row under a screen point, with the x position in shelf units. */
export function hitRow(cx, cy){
  for(let r = 0; r < rowEls.length; r++){
    const b = rowEls[r].getBoundingClientRect();
    if(cx >= b.left - 14 && cx <= b.right + 14 && cy >= b.top - 6 && cy <= b.bottom + 18)
      return { r, xU: ((cx - b.left) / ui.scale) / U2PX };
  }
  return null;
}
