/**
 * Camera over the room: an overview of one bookcase, or zoomed into a single bay.
 * The whole room strip is moved with one CSS transform; positions are in design pixels.
 */
import { bayEls, bookEls, cam, caseEls, dur, films, rowEls, state, ui } from '../core/state.js';
import { $, clamp, esc } from '../core/util.js';
import { t } from '../i18n/index.js';
import { BAYS, SHELVES, shownName } from '../library/books.js';
import { updateNav } from '../years/years.js';

const CAMERA_MS = 820;

/** Bay / bookcase boxes relative to the strip (unscaled). */
export function bayBox(b){
  const el = bayEls[b], ce = el.closest('.case');
  return { x: ce.offsetLeft + el.offsetLeft, y: ce.offsetTop + el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
}
export function caseBox(c){
  const el = caseEls[c];
  return { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
}

/** Zoom level for a bay: fill most of the width (at most 1.45×); the tall bay is panned vertically. */
export function zoomScale(r){
  if(cam.tall) return Math.min(1.45, (innerWidth - 16) / r.w);
  return Math.min(1.45, innerWidth * .86 / (r.w + 56));
}

/** Top of the free area under the toolbar (the toolbar wraps to two lines on small screens). */
export function chromeBottom(){
  const els = [...document.querySelectorAll('.corner.tr, .search .sbox')];
  return Math.max(56, Math.round(Math.max(0, ...els.map(e => e.getBoundingClientRect().bottom)) + 8));
}

/** Can the current view be panned vertically? (zoomed into a tall bay, or the tall bookcase) */
export function pannable(){
  if(cam.zoomed){ const r = bayBox(cam.bay); return r.h * ui.scale > innerHeight - chromeBottom() - 24; }
  if(cam.tall){ const cb = caseBox(cam.case || 0); return cb.h * ui.scale > innerHeight - chromeBottom() - 60; }
  return false;
}

/** Pan vertically by dy screen pixels (clamped by applyCam). */
export function panBy(dy){
  cam.y += dy;
  applyCam(true);
}

export function applyCam(instant){
  const strip = $('#strip'), vw = innerWidth, vh = innerHeight;
  let S, X, Y;
  if(!cam.zoomed && cam.tall){
    /* Tall bookcase: as wide as the screen, panned vertically. The year title sits above it. */
    const cb = caseBox(cam.case || 0);
    S = Math.min(1, (vw - 12) / cb.w);
    const top = chromeBottom() + 78 * S, bottom = vh - 14;          // 78: the year title above the case
    X = vw / 2 - (cb.x + cb.w / 2) * S;
    if(cb.h * S <= bottom - top){ Y = (top + bottom - cb.h * S) / 2 - cb.y * S; }
    else {
      if(!Number.isFinite(cam.y)) cam.y = top - cb.y * S;
      Y = clamp(cam.y, bottom - (cb.y + cb.h) * S, top - cb.y * S);
    }
    cam.y = Y;
  } else if(!cam.zoomed){
    const cb = caseBox(cam.case || 0);
    /* Keep the bookcase clear of the toolbar and the year title above it (top) and the hint line (bottom). */
    const top = Math.max(112, chromeBottom() + 56), bottom = vh - 30;
    S = Math.min(1, (vw - 130) / cb.w, (bottom - top) / cb.h);
    X = vw / 2 - (cb.x + cb.w / 2) * S;
    Y = (top + bottom - cb.h * S) / 2 - cb.y * S;
  } else {
    const r = bayBox(cam.bay);
    S = zoomScale(r);
    X = vw / 2 - (r.x + r.w / 2) * S;
    /* On phones the "whole bookcase" button sits under the search. */
    const back = document.getElementById('backBtn'), top = cam.tall ? Math.max(chromeBottom(), back.getBoundingClientRect().bottom + 8) : 70, bottom = vh - 24;
    if(r.h * S <= bottom - top){ Y = (top + bottom) / 2 - (r.y + r.h / 2) * S; cam.y = Y; }
    else { cam.y = clamp(cam.y, bottom - (r.y + r.h) * S, top - r.y * S); Y = cam.y; }
  }
  ui.scale = S;
  strip.classList.toggle('instant', !!instant);
  strip.style.transform = `translate(${X}px,${Y}px) scale(${S})`;
  strip.classList.toggle('zoomed', cam.zoomed);
  bayEls.forEach((el, k) => el.classList.toggle('focus', cam.zoomed && k === cam.bay));
  document.body.classList.toggle('zoomed', cam.zoomed);
  const touch = matchMedia('(pointer: coarse)').matches;
  $('#shelfHint').textContent = t(`hint.${cam.zoomed ? 'zoomed' : cam.tall ? 'tall' : 'overview'}${touch ? 'Touch' : ''}`);
  updateNav();
  hideTag();
  if(!instant){
    state.camMoving = true;
    clearTimeout(cam.t);
    cam.t = setTimeout(() => { state.camMoving = false; }, CAMERA_MS);
  }
}

/** Zoom into bay b; optionally center vertically on a row. */
export function zoomTo(b, rowFocus){
  cam.zoomed = true; cam.bay = b; cam.case = Math.floor(b / BAYS);
  const r = bayBox(b), S = zoomScale(r);
  cam.y = rowFocus === undefined ? Infinity
    : innerHeight / 2 - (r.y + rowEls[rowFocus].offsetTop + rowEls[rowFocus].offsetHeight / 2) * S;
  applyCam(false);
}

export function zoomOut(){
  if(!cam.zoomed) return;
  cam.zoomed = false;
  if(cam.tall){
    /* Back to the tall bookcase with the bay we were in centred on screen. */
    const r = bayBox(cam.bay), cb = caseBox(cam.case || 0), S = Math.min(1, (innerWidth - 12) / cb.w);
    cam.y = cam.bay % BAYS === 0 ? Infinity : innerHeight / 2 - (r.y + r.h / 2) * S;   // the first bay: from the very top
  }
  applyCam(false);
}

/* ----- Brass name tag on hover ----- */

export function showTag(i){
  if(ui.carry || state.open || state.busy || state.camMoving || ui.modal) return;
  const f = films[i], el = bookEls[i], r = el.getBoundingClientRect(), tag = $('#spineTag');
  tag.innerHTML = `${esc(shownName(f))}<span>${f.year || ''}</span>`;
  tag.classList.remove('below');
  const w = tag.offsetWidth, h = tag.offsetHeight, pad = 10, cx = r.left + r.width / 2;
  /* Keep the tag on screen horizontally; the arrow keeps pointing at the book. */
  const left = clamp(cx, w / 2 + pad, innerWidth - w / 2 - pad);
  tag.style.setProperty('--ax', clamp(cx - left, -w / 2 + 12, w / 2 - 12) + 'px');
  /* No room above the book: open below it. */
  const below = r.top - 14 - h < pad;
  tag.classList.toggle('below', below);
  tag.style.left = left + 'px';
  tag.style.top = (below ? Math.min(r.bottom + 14, innerHeight - h - pad) : r.top - 14) + 'px';
  tag.classList.add('on');
}

export function hideTag(){
  const tag = document.getElementById('spineTag');
  if(tag) tag.classList.remove('on');
}

/** Glow a book twice so the eye finds it (zooming to its bay first when needed). */
export function pulseBook(i){
  const f = films[i], el = bookEls[i];
  if(!el) return;
  const go = () => el.animate(
    [{ filter: 'brightness(1)' }, { filter: 'brightness(1.6) drop-shadow(0 0 10px rgba(255,214,150,.8))' }, { filter: 'brightness(1)' }],
    { duration: dur(1100), iterations: 2, easing: 'ease-in-out' });
  if(cam.zoomed && f.place && Math.floor(f.place.row / SHELVES) !== cam.bay){ zoomTo(Math.floor(f.place.row / SHELVES), f.place.row); setTimeout(go, 800); }
  else go();
}
