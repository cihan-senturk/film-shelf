/** Modal dialogs (add, edit, settings, confirmations). Only one is open at a time. */
import { ICON } from './icons.js';
import { ui } from '../core/state.js';
import { esc, fadeOut, mk } from '../core/util.js';
import { t } from '../i18n/index.js';
import { hideTag } from '../shelf/camera.js';

/** Standard header with a title and a close button. */
export const modalHead = title =>
  `<div class="m-head"><h2>${esc(title)}</h2><button class="m-x" aria-label="${esc(t('common.close'))}">${ICON.close}</button></div>`;

export function openModal(html, opts = {}){
  closeModal(true);
  const bg = mk(`<div class="modal-bg"><div class="modal${opts.wide ? ' wide' : ''}" role="dialog" aria-modal="true">${html}</div></div>`);
  document.body.appendChild(bg);
  hideTag();
  bg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
  bg.firstElementChild.animate([{ opacity: 0, transform: 'translateY(14px) scale(.985)' }, { opacity: 1, transform: 'none' }],
    { duration: 300, easing: 'cubic-bezier(.2,.7,.2,1)' });
  bg.addEventListener('pointerdown', e => { if(e.target === bg) closeModal(); });
  ui.modal = { bg, prevFocus: document.activeElement };
  const x = bg.querySelector('.m-x');
  if(x) x.onclick = () => closeModal();
  return bg.firstElementChild;
}

export function closeModal(instant){
  if(!ui.modal) return;
  const m = ui.modal;
  ui.modal = null;
  if(instant) m.bg.remove();
  else fadeOut(m.bg, 160).then(() => m.bg.remove());
  if(m.prevFocus && m.prevFocus.focus) m.prevFocus.focus({ preventScroll: true });
}

/** A yes/no confirmation using the app's own dialog (browser dialogs would block animations). */
export function confirmDialog({ title, message, confirmLabel, danger = true, onConfirm }){
  const m = openModal(`${modalHead(title)}<div class="m-body">
    <p class="confirm">${esc(message)}</p>
    <div class="m-actions"><button class="btn quiet" data-act="cancel">${esc(t('common.cancel'))}</button>
    <button class="btn ${danger ? 'danger' : 'primary'}" data-act="ok">${esc(confirmLabel)}</button></div></div>`);
  m.querySelector('[data-act=cancel]').onclick = () => closeModal();
  m.querySelector('[data-act=ok]').onclick = () => { closeModal(); onConfirm(); };
  setTimeout(() => m.querySelector('[data-act=cancel]').focus(), 40);
  return m;
}

/** Remember the last pointer position (a new book appears under it). */
export function initPointerTracking(){
  addEventListener('pointermove', e => { ui.pointer = { x: e.clientX, y: e.clientY }; }, true);
}
