/**
 * Touch screens: a finger dragged over the room scrolls the view vertically (the tall bookcase or a
 * zoomed bay), with a little momentum when let go. Books are picked up with a long press instead
 * (shelf/carry.js), so scrolling over the books works too.
 */
import { cam, state, ui } from '../core/state.js';
import { applyCam, pannable } from './camera.js';
import { clearPending } from './carry.js';
import { swap } from '../detail/book3d.js';

const START_PX = 8;
let pan = null, glide = 0;

export function initTouch(){
  const room = document.querySelector('.room');
  room.addEventListener('pointerdown', e => {
    cancelAnimationFrame(glide);
    if(e.pointerType === 'mouse' || ui.carry || state.open || state.busy || ui.modal) return;
    pan = { id: e.pointerId, x: e.clientX, y: e.clientY, y0: cam.y, onBook: !!e.target.closest('.book'), moving: false, v: 0, t: performance.now(), ly: e.clientY };
  });
  addEventListener('pointermove', e => {
    if(!pan || e.pointerId !== pan.id || ui.carry) return;
    if(ui.pending && ui.pending.armed) { pan = null; return; }     // the book was picked up
    const dy = e.clientY - pan.y;
    if(!pan.moving){
      if(Math.hypot(e.clientX - pan.x, dy) < START_PX) return;
      pan.moving = true;
      clearPending();
      if(pan.onBook) ui.suppressClick = true;
    }
    if(!pannable() || state.camMoving) return;
    const now = performance.now();
    pan.v = (e.clientY - pan.ly) / Math.max(1, now - pan.t);
    pan.t = now; pan.ly = e.clientY;
    cam.y = pan.y0 + dy;
    applyCam(true);
  });
  const end = e => {
    if(!pan || e.pointerId !== pan.id) return;
    if(pan.moving){
      ui.lastCarryEnd = performance.now();     // the bay under the finger must not take this as a tap
      momentum(pan.v);
    }
    pan = null;
  };
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
  room.addEventListener('contextmenu', e => { if(e.pointerType !== 'mouse') e.preventDefault(); });

  /* An open book: a sideways swipe goes to the neighbouring film (the arrow keys on a keyboard). */
  let swipe = null;
  addEventListener('pointerdown', e => {
    swipe = e.pointerType !== 'mouse' && state.open && !state.busy && !e.target.closest('button, a, input, textarea')
      ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() } : null;
  }, true);
  addEventListener('pointerup', e => {
    const s = swipe; swipe = null;
    if(!s || e.pointerId !== s.id || !state.open || state.busy) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if(Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6 && performance.now() - s.t < 700) swap(dx < 0 ? 1 : -1);
  }, true);
}

/** Keep sliding after a flick, slowing down. v: pixels per millisecond. */
function momentum(v){
  if(state.reduced || Math.abs(v) < .25) return;
  let last = performance.now();
  const step = now => {
    const dt = now - last; last = now;
    v *= Math.pow(.994, dt);
    if(Math.abs(v) < .03 || ui.carry || state.open || !pannable()) return;
    const before = cam.y;
    cam.y += v * dt;
    applyCam(true);
    if(Math.abs(cam.y - before) < .1) return;   // reached the end
    glide = requestAnimationFrame(step);
  };
  glide = requestAnimationFrame(step);
}
