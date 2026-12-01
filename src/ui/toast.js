/** Short notifications at the bottom of the screen, optionally with one action button. */
import { $, esc, mk } from '../core/util.js';

let timer;

/** toast(message), toast(message, { label, fn }) or toast(message, action, durationMs) */
export function toast(message, action, duration){
  const el = $('#toast');
  el.textContent = message;
  el.classList.toggle('has-act', !!action);
  if(action){
    const b = mk(`<button type="button">${esc(action.label)}</button>`);
    b.onclick = () => { el.classList.remove('on'); action.fn(); };
    el.appendChild(b);
  }
  el.classList.add('on');
  clearTimeout(timer);
  timer = setTimeout(() => el.classList.remove('on'), duration || (action ? 5000 : 2400));
}
