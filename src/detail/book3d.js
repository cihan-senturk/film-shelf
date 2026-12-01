/**
 * Detail view: the book is pulled off the shelf as a real 3D box (spine, covers, page edges),
 * turns to show its cover (the poster) and settles next to the info panel. Closing reverses it.
 *
 * Key details that make it feel physical:
 *  - The 3D clone is built at its final (large) size and scaled down, so the cover stays crisp.
 *  - The perspective origin ("camera") sits right over the book while it is on the shelf, so the
 *    book faces the viewer squarely and slides straight in and out; it glides to the screen centre
 *    as the book flies out.
 *  - Hand-over: the real shelf book (and its shadow) fades in under the clone before the clone fades.
 */
import { bookEls, cam, dur, films, room, rowEls, state, ui } from '../core/state.js';
import { $, EASE_POS, EASE_ROT, fadeOut, freeze, mk } from '../core/util.js';
import { makePanel, revealPanel } from './panel.js';
import { bayOfRow, caseOfRow } from '../library/books.js';
import { applyCam, bayBox, hideTag, zoomScale } from '../shelf/camera.js';
import { layoutRow } from '../shelf/layout.js';
import { posterHTML } from '../shelf/poster.js';
import { spineHTML } from '../shelf/spine.js';

const PERSP = 2400, PERSP_Y = .32;

/** Open book i; a leaning book first straightens up. */
export function requestOpen(i){
  if(state.open || state.busy || ui.carry || state.camMoving) return;
  hideTag();
  const f = films[i], wasLeaning = !!f.lean;
  f.held = true;
  layoutRow(f.place.row);
  if(wasLeaning && !state.reduced){ state.busy = true; setTimeout(() => { state.busy = false; open(i); }, dur(420)); }
  else open(i);
}

/** Give a book back to the shelf layout (it may lean again). */
export function release(i){
  const f = films[i];
  if(!f) return;
  f.held = false;
  if(f.place) layoutRow(f.place.row);
}

/** Books of the current room in shelf order (for ← → in the detail view). */
export function readingOrder(){
  return films.map((f, i) => ({ f, i }))
    .filter(o => !o.f.deleted && o.f.place && o.f.place.year === room.year && !o.f.carried)
    .sort((a, b) => a.f.place.row - b.f.place.row || a.f.place.x - b.f.place.x)
    .map(o => o.i);
}

/** Where the poster and the panel go: side by side on wide screens, stacked on narrow ones. */
function layout(){
  const vw = innerWidth, vh = innerHeight;
  if(vw >= 860){
    const panelW = Math.min(440, vw * .36), gap = Math.max(40, Math.min(84, vw * .05));
    let Hf = Math.min(vh * .78, 780), Df = Hf * 2 / 3;
    const maxD = vw - panelW - gap - 96;
    if(Df > maxD){ Df = maxD; Hf = Df * 1.5; }
    const left = (vw - (Df + gap + panelW)) / 2;
    return { wide: true, Hf, Df, pcx: left + Df / 2, pcy: vh / 2, panel: { left: left + Df + gap, width: panelW } };
  }
  const Hf = Math.min(vh * .46, (vw - 64) * 1.5), Df = Hf * 2 / 3, top = vw < 560 ? 22 : 30;
  return { wide: false, Hf, Df, pcx: vw / 2, pcy: top + Hf / 2, panel: { left: 24, width: vw - 48, top: top + Hf + 30 } };
}

/** Sizes of the 3D book: Hf/Df final height/depth (poster size), Tf thickness, s0 shelf scale, (sx, sy) shelf centre. */
function geometry(i){
  const f = films[i], el = bookEls[i], r = el.getBoundingClientRect(), L = layout();
  const k = L.Hf / f.H;
  return { f, el, L, k, Hf: L.Hf, Df: L.Df, Tf: f.T * k, s0: r.height / L.Hf, sx: r.left + r.width / 2, sy: r.top + r.height / 2 };
}

const posT = (x, y, z, s) => `translate3d(${x}px,${y}px,${z}px) scale(${s})`;
/** Top surface of the shelf board the book stands on. */
const plankTop = el => el.closest('.row').getBoundingClientRect().bottom;
const camAt = (x, y) => `${x}px ${y}px`;
const camHome = () => camAt(innerWidth * .5, innerHeight * PERSP_Y);

/** Lift needed so the book's bottom stays above the shelf board while pulled toward the viewer (perspective drops it). */
function liftFor(bottomY, zFront, pt, oy){
  const m = PERSP / (PERSP - zFront);
  return Math.max(4, bottomY - oy - (pt - 2 - oy) / m + 1);
}

function buildClone(i){
  const g = geometry(i), { f, k, Tf, Df, Hf } = g;
  const stage = mk(`<div class="stage" aria-hidden="true"><div class="w-pos"><div class="w-tilt"><div class="w-rot">
    <div class="b3" style="width:${Tf}px;height:${Hf}px;margin-left:${-Tf / 2}px;margin-top:${-Hf / 2}px;--c:${f.color}">
      <div class="f f-spine" style="width:${Tf}px;height:${Hf}px;transform:translateZ(${Df / 2}px)">${spineHTML(f, k)}<div class="sh"></div></div>
      <div class="f pages-v" style="width:${Tf}px;height:${Hf}px;transform:rotateY(180deg) translateZ(${Df / 2}px)"><div class="sh" style="opacity:.28"></div></div>
      <div class="f f-cover" style="width:${Df}px;height:${Hf}px;left:${(Tf - Df) / 2}px;transform:rotateY(90deg) translateZ(${Tf / 2}px)">${posterHTML(f, undefined, 'w780')}<div class="hinge"></div><div class="sheen"></div><div class="sh"></div></div>
      <div class="f f-back" style="width:${Df}px;height:${Hf}px;left:${(Tf - Df) / 2}px;transform:rotateY(-90deg) translateZ(${Tf / 2}px)"><div class="sh" style="opacity:.35"></div></div>
      <div class="f pages-h" style="width:${Tf}px;height:${Df}px;top:${(Hf - Df) / 2}px;transform:rotateX(90deg) translateZ(${Hf / 2}px)"></div>
      <div class="f pages-h" style="width:${Tf}px;height:${Df}px;top:${(Hf - Df) / 2}px;transform:rotateX(-90deg) translateZ(${Hf / 2}px)"><div class="sh" style="opacity:.5"></div></div>
    </div></div></div></div></div>`);
  return {
    g, stage,
    pos: stage.querySelector('.w-pos'), tilt: stage.querySelector('.w-tilt'), rot: stage.querySelector('.w-rot'),
    shSpine: stage.querySelector('.f-spine .sh'), shCover: stage.querySelector('.f-cover .sh'), sheen: stage.querySelector('.sheen'),
  };
}

function setFinal(c){
  const { L, Tf } = c.g;
  c.pos.style.transform = posT(L.pcx, L.pcy, -Tf / 2, 1);
  c.tilt.style.transform = 'rotateX(0deg)';
  c.rot.style.transform = 'rotateY(-90deg)';
  c.shSpine.style.opacity = .75;
  c.shCover.style.opacity = 0;
}

/** A soft light sweep across the cover once it has settled. */
function sheen(c){
  if(state.reduced) return;
  c.sheen.animate([{ opacity: 0, transform: 'translateX(-55%)' }, { opacity: 1, offset: .35 }, { opacity: 0, transform: 'translateX(55%)' }],
    { duration: dur(1300), easing: 'cubic-bezier(.4,0,.2,1)' });
}

function makeBackdrop(f){
  const bd = mk(`<div class="bd"><div class="bd-img">${posterHTML(f)}</div></div>`);
  bd.addEventListener('click', close);
  document.body.appendChild(bd);
  return bd;
}

function open(i){
  if(state.open || state.busy) return;
  state.busy = true;
  const c = buildClone(i), g = c.g, L = g.L;
  /* zA: spine face at z = 0 (identical to the flat shelf book) · zP: pulled toward the viewer */
  const zA = -g.s0 * g.Df / 2, zP = zA + g.s0 * g.Df * .95;
  const lift = liftFor(g.sy + g.s0 * g.Hf / 2, zP + g.s0 * g.Df / 2, plankTop(g.el), g.sy);
  c.stage.style.perspectiveOrigin = camAt(g.sx, g.sy);
  const T = { start: posT(g.sx, g.sy, zA, g.s0), pulled: posT(g.sx, g.sy - lift, zP, g.s0), end: posT(L.pcx, L.pcy, -g.Tf / 2, 1) };
  c.pos.style.transform = T.start;
  c.tilt.style.transform = 'rotateX(0deg)';
  c.rot.style.transform = 'rotateY(0deg)';
  c.shCover.style.opacity = .6;
  document.body.appendChild(c.stage);
  /* The real book (and its shadow on the neighbour) fades out underneath the clone. */
  const fadeOrig = g.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: state.reduced ? 120 : dur(220), easing: 'ease-out', fill: 'forwards' });
  fadeOrig.finished.then(() => { g.el.style.visibility = 'hidden'; fadeOrig.cancel(); });
  const bd = makeBackdrop(g.f), panel = makePanel(g.f, L);
  const s = state.open = { i, c, bd, panel, anims: [] };
  document.body.classList.add('is-open');

  if(state.reduced){
    setFinal(c);
    c.stage.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
    bd.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, fill: 'forwards' });
    revealPanel(panel, 0);
    state.busy = false;
    $('#closeBtn').focus({ preventScroll: true });
    return;
  }
  /* Pull out (0–30%), then fly to the centre while turning to the cover, with a slight tilt that shows the page edges. */
  const o = { duration: dur(1000), fill: 'forwards' };
  s.anims.push(
    c.pos.animate([
      { transform: T.start, easing: 'cubic-bezier(.33,0,.2,1)' },
      { transform: T.pulled, offset: .3, easing: EASE_POS },
      { transform: T.end }], o),
    c.tilt.animate([
      { transform: 'rotateX(0deg)' },
      { transform: 'rotateX(0deg)', offset: .3, easing: 'cubic-bezier(.4,0,.3,1)' },
      { transform: 'rotateX(-12deg)', offset: .62, easing: 'cubic-bezier(.3,0,.2,1)' },
      { transform: 'rotateX(0deg)' }], o),
    c.rot.animate([
      { transform: 'rotateY(0deg)', easing: 'cubic-bezier(.5,0,.7,.4)' },
      { transform: 'rotateY(-5deg)', offset: .3, easing: EASE_ROT },
      { transform: 'rotateY(-90deg)' }], o),
    c.stage.animate([
      { perspectiveOrigin: camAt(g.sx, g.sy) },
      { perspectiveOrigin: camAt(g.sx, g.sy), offset: .3, easing: 'cubic-bezier(.4,0,.2,1)' },
      { perspectiveOrigin: camHome() }], o),
    c.shSpine.animate([{ opacity: 0 }, { opacity: 0, offset: .3 }, { opacity: .75 }], o),
    c.shCover.animate([{ opacity: .6 }, { opacity: .6, offset: .3 }, { opacity: 0, offset: .85 }, { opacity: 0 }], o),
  );
  s.anims.push(bd.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur(800), delay: dur(280), easing: 'ease-out', fill: 'both' }));
  revealPanel(panel, 640);
  s.anims[0].finished.then(() => {
    state.busy = false; s.settled = true; sheen(c);
    $('#closeBtn').focus({ preventScroll: true });
  }).catch(() => {});
}

/** Close the detail view (works mid-opening too: starts from the current animated state). */
export function close(){
  const s = state.open;
  if(!s || s.closing || state.switching) return;
  s.closing = true; state.busy = true;
  freeze(s.anims);
  const c = s.c, g = c.g;
  const r = g.el.getBoundingClientRect(), s0 = r.height / g.Hf, sx = r.left + r.width / 2, sy = r.top + r.height / 2;
  const zA = -s0 * g.Df / 2, zP = zA + s0 * g.Df * .95;
  document.body.classList.remove('is-open');
  fadeOut(s.panel, state.reduced ? 120 : dur(180));
  fadeOut(s.bd, state.reduced ? 220 : dur(620));
  const cleanup = () => {
    c.stage.remove(); s.bd.remove(); s.panel.remove();
    state.open = null; state.busy = false;
    release(s.i);
    g.el.focus({ preventScroll: true });
  };
  /* Hand-over: real book + shadow fade in under the clone, then the clone fades — no snap. */
  const done = () => {
    g.el.style.visibility = '';
    const aIn = g.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur(200), easing: 'ease-out', fill: 'forwards' });
    aIn.finished
      .then(() => { aIn.cancel(); return c.stage.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur(170), easing: 'ease-out', fill: 'forwards' }).finished; })
      .then(cleanup);
  };
  if(state.reduced){ fadeOut(c.stage, 200).then(() => { g.el.style.visibility = ''; cleanup(); }); return; }
  /* Settled: start from exact values. Interrupted mid-opening: from the current matrices. */
  const cur = el => getComputedStyle(el).transform;
  const from = s.settled
    ? { pos: posT(g.L.pcx, g.L.pcy, -g.Tf / 2, 1), tilt: 'rotateX(0deg)', rot: 'rotateY(-90deg)' }
    : { pos: cur(c.pos), tilt: cur(c.tilt), rot: cur(c.rot) };
  const o = { duration: dur(1100), fill: 'forwards' };
  const lift = liftFor(sy + r.height / 2, zP + s0 * g.Df / 2, plankTop(g.el), sy);
  const camFrom = s.settled ? camHome() : getComputedStyle(c.stage).perspectiveOrigin;
  const AT = .58;   // arrival in front of the slot, already square to the shelf
  /* The camera reaches the book's position as it arrives, so the book is square-on and slides straight in. */
  c.stage.animate([
    { perspectiveOrigin: camFrom, easing: 'cubic-bezier(.4,0,.2,1)' },
    { perspectiveOrigin: camAt(sx, sy), offset: AT },
    { perspectiveOrigin: camAt(sx, sy) }], o);
  /* 1) turn and travel to the front of the slot, easing to a stop  2) a gentle push into place */
  const a = c.pos.animate([
    { transform: from.pos, easing: 'cubic-bezier(.4,0,.2,1)' },
    { transform: posT(sx, sy - lift, zP, s0), offset: AT, easing: 'cubic-bezier(.4,.1,.25,1)' },
    { transform: posT(sx, sy, zA, s0) }], o);
  c.rot.animate([
    { transform: from.rot, easing: 'cubic-bezier(.45,0,.2,1)' },
    { transform: 'rotateY(0deg)', offset: AT - .03 },
    { transform: 'rotateY(0deg)' }], o);
  c.tilt.animate([
    { transform: from.tilt, easing: 'ease-in-out' },
    { transform: 'rotateX(-8deg)', offset: .26, easing: 'ease-in-out' },
    { transform: 'rotateX(0deg)', offset: AT - .05 },
    { transform: 'rotateX(0deg)' }], o);
  c.shSpine.animate([{ opacity: getComputedStyle(c.shSpine).opacity, easing: 'ease-in-out' }, { opacity: 0, offset: AT }, { opacity: 0 }], o);
  c.shCover.animate([{ opacity: getComputedStyle(c.shCover).opacity, easing: 'ease-in-out' }, { opacity: .6, offset: AT }, { opacity: .6 }], o);
  a.finished.then(done).catch(() => {});
}

/** ← → in the detail view: slide to the neighbouring book (the camera follows behind the backdrop). */
export function swap(dir){
  const s = state.open;
  if(!s || state.busy || s.closing) return;
  const ord = readingOrder(), k = ord.indexOf(s.i);
  const j = ord[(k + dir + ord.length) % ord.length];
  if(!cam.zoomed && caseOfRow(films[j].place.row) !== cam.case){ cam.case = caseOfRow(films[j].place.row); applyCam(true); }
  if(cam.zoomed && j !== s.i){
    const jr = films[j].place.row;
    cam.bay = bayOfRow(jr);
    const r = bayBox(cam.bay);
    cam.y = innerHeight / 2 - (r.y + rowEls[jr].offsetTop + rowEls[jr].offsetHeight / 2) * zoomScale(r);
    applyCam(true);
  }
  if(j === s.i) return;
  state.busy = true;
  freeze(s.anims);
  films[j].held = true;
  layoutRow(films[j].place.row);
  const c = buildClone(j), g = c.g;
  setFinal(c);
  document.body.appendChild(c.stage);
  g.el.style.visibility = 'hidden';
  const old = s;
  old.c.stage.animate([{ opacity: 1, transform: 'translateX(0)' }, { opacity: 0, transform: `translateX(${-dir * 80}px)` }],
    { duration: state.reduced ? 150 : dur(360), easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' })
    .finished.then(() => { old.c.stage.remove(); old.c.g.el.style.visibility = ''; release(old.i); });
  fadeOut(old.panel, state.reduced ? 100 : dur(160)).then(() => old.panel.remove());
  const bd = makeBackdrop(g.f);
  bd.animate([{ opacity: 0 }, { opacity: 1 }], { duration: state.reduced ? 200 : dur(650), easing: 'ease-out', fill: 'forwards' })
    .finished.then(() => old.bd.remove());
  const panel = makePanel(g.f, g.L);
  state.open = { i: j, c, bd, panel, anims: [] };
  const aIn = c.stage.animate([{ opacity: 0, transform: `translateX(${dir * 80}px)` }, { opacity: 1, transform: 'translateX(0)' }],
    { duration: state.reduced ? 180 : dur(580), delay: state.reduced ? 0 : dur(110), easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'both' });
  revealPanel(panel, 200);
  aIn.finished.then(() => {
    state.busy = false;
    if(state.open && state.open.c === c) state.open.settled = true;
    sheen(c);
  });
}

/** After an edit while open: update the 3D book, backdrop and panel in place. */
export function refreshOpen(){
  const s = state.open, c = s.c, f = films[s.i];
  c.stage.querySelector('.f-spine .spine').outerHTML = spineHTML(f, c.g.k);
  c.stage.querySelector('.f-cover .poster').outerHTML = posterHTML(f, undefined, 'w780');
  c.stage.querySelector('.b3').style.setProperty('--c', f.color);
  s.bd.querySelector('.bd-img').innerHTML = posterHTML(f);
  const np = makePanel(f, c.g.L);
  s.panel.remove(); s.panel = np;
  revealPanel(np, 0);
}

/** Dissolve the detail view without flying back (the book was deleted or moved to another year). */
export function dissolveOpen(s){
  freeze(s.anims);
  state.busy = true;
  document.body.classList.remove('is-open');
  s.c.stage.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.97)' }], { duration: dur(420), easing: 'ease-in', fill: 'forwards' });
  fadeOut(s.panel, dur(200));
  fadeOut(s.bd, dur(520)).then(() => { s.c.stage.remove(); s.bd.remove(); s.panel.remove(); state.open = null; state.busy = false; });
}
