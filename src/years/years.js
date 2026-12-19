/**
 * Years as rooms. Within a year the camera walks sideways between bookcases; moving to another
 * year is entering another room: the room darkens, the year appears, the new room lights up.
 */
import { cam, dur, films, room, state, ui } from '../core/state.js';
import { canShareFiles } from '../ui/share.js';
import { $, esc, todayISO } from '../core/util.js';
import { t } from '../i18n/index.js';
import { ROMAN, caseOfRow, inYear } from '../library/books.js';
import { applyCam, hideTag } from '../shelf/camera.js';
import { exportRoomImage } from '../shelf/export.js';
import { renderRoom } from '../shelf/room.js';
import { closeModal, modalHead, openModal } from '../ui/modal.js';

/** Targets of the ‹ › arrows: { year, case, label } or null. */
export const nav = { prev: null, next: null };

/** Years with books, plus this year and the year on screen. Ascending. */
export function yearsList(){
  const ys = new Set(films.filter(f => !f.deleted && f.place).map(f => f.place.year));
  ys.add(+todayISO().slice(0, 4));
  ys.add(room.year);
  return [...ys].sort((a, b) => a - b);
}

/** Number of bookcases a year's room needs. */
export function casesOf(y){
  const u = inYear(y).map(f => caseOfRow(f.place.row));
  return Math.max(1, u.length ? Math.max(...u) + 1 : 1);
}

export function updateNav(){
  const ys = yearsList(), k = ys.indexOf(room.year), c = cam.case || 0;
  const caseLabel = n => t('years.caseN', { n: ROMAN[n] });
  nav.prev = c > 0 ? { year: room.year, case: c - 1, label: caseLabel(c - 1) }
           : k > 0 ? { year: ys[k - 1], case: casesOf(ys[k - 1]) - 1, label: String(ys[k - 1]) } : null;
  nav.next = c < room.cases - 1 ? { year: room.year, case: c + 1, label: caseLabel(c + 1) }
           : k < ys.length - 1 ? { year: ys[k + 1], case: 0, label: String(ys[k + 1]) } : null;
  [['#navL', nav.prev], ['#navR', nav.next]].forEach(([sel, target]) => {
    const el = $(sel);
    el.hidden = !target;
    if(target){
      el.querySelector('span').textContent = target.label;
      el.querySelector('button').setAttribute('aria-label', t('years.goTo', { label: target.label }));
    }
  });
}

/** Same year: walk sideways. Another year: change rooms. */
export function goTo(target){
  if(!target || state.busy || state.camMoving || ui.carry || state.open) return;
  if(target.year === room.year){ cam.case = target.case; cam.zoomed = false; applyCam(false); }
  else switchYear(target.year, { caseIdx: target.case });
}

/** Enter another year's room. Also used behind an open detail view (the room changes, the book stays on screen). */
export async function switchYear(y, opts = {}){
  if(y === room.year){
    if(opts.caseIdx !== undefined){ cam.case = opts.caseIdx; applyCam(false); }
    return;
  }
  state.busy = true; state.switching = true;
  hideTag();
  const strip = $('#strip'), flash = $('#yearFlash'), quick = state.reduced;
  flash.innerHTML = `<div>${y}<small>${esc(t('years.filmCount', { n: inYear(y).length }))}</small></div>`;
  await strip.animate([{ opacity: 1 }, { opacity: 0 }], { duration: quick ? 120 : dur(380), easing: 'ease-in', fill: 'forwards' }).finished;
  renderRoom(y, opts.caseIdx ?? 0);   // built in the dark; stays hidden until the year title has passed
  if(!quick){
    await flash.animate([
      { opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'scale(1)', offset: .35 },
      { opacity: 1, offset: .6 }, { opacity: 0, transform: 'scale(1.02)' }], { duration: dur(1100), easing: 'ease-in-out' }).finished;
  }
  await strip.animate([{ opacity: 0, filter: 'brightness(.5)' }, { opacity: 1, filter: 'brightness(1)' }],
    { duration: quick ? 150 : dur(600), easing: 'ease-out', fill: 'forwards' }).finished;
  strip.getAnimations().forEach(a => a.cancel());
  state.busy = false; state.switching = false;
}

/** The year plate opens a list of all years. */
export function openYearMenu(){
  if(ui.carry || state.open || state.busy || ui.modal) return;
  const ys = yearsList().slice().reverse();
  const m = openModal(`${modalHead(t('years.title'))}<div class="m-body"><div class="years">${
    ys.map(y => {
      const n = inYear(y).length, c = casesOf(y);
      const parts = [t('years.filmCount', { n })];
      if(c > 1) parts.push(t('years.caseCount', { n: c }));
      if(y === room.year) parts.push(t('years.youAreHere'));
      return `<button class="yr${y === room.year ? ' on' : ''}" data-y="${y}"><b>${y}</b><span>${esc(parts.join(' · '))}</span></button>`;
    }).join('')
  }</div>
    <div class="m-actions left"><button class="btn quiet" id="exportImg">${esc(t('export.button', { year: room.year }))}</button>
      ${canShareFiles() ? `<button class="btn quiet" id="shareImg">${esc(t('export.share'))}</button>` : ''}</div>
    <p class="note-s">${esc(t('export.hint'))}</p></div>`);
  m.querySelectorAll('.yr').forEach(b => { b.onclick = () => { closeModal(); switchYear(+b.dataset.y); }; });
  m.querySelector('#exportImg').onclick = () => { closeModal(); exportRoomImage(); };
  const share = m.querySelector('#shareImg');
  if(share) share.onclick = () => { closeModal(); exportRoomImage('share'); };
  setTimeout(() => m.querySelector('.yr.on')?.focus(), 40);
}
