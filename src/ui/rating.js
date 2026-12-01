/**
 * 10-star rating input with half points: the left half of a star gives .5, the right half a whole point.
 * Arrow keys step by .5. Values are stored as integers 0–20 (0 = no rating).
 */
import { clamp, esc } from '../core/util.js';
import { fmtNumber, t } from '../i18n/index.js';

export const STAR_PATH = 'M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 20.9l1.6-7L2 9.2l7.1-.6z';
const STAR_SVG = `<svg viewBox="0 0 24 24"><path d="${STAR_PATH}"/></svg>`;

export function ratingHTML(){
  let h = `<div class="rate" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="10" aria-label="${esc(t('rating.aria'))}">`;
  for(let i = 0; i < 10; i++) h += `<span class="rs" data-i="${i}">${STAR_SVG}<span class="rf">${STAR_SVG}</span></span>`;
  return h + `<span class="rv-num">—</span><button type="button" class="link rclr">${esc(t('rating.clear'))}</button></div>
    <small class="rate-hint">${esc(t('rating.shortcut'))}</small>`;
}

export function bindRating(el, initial, onChange){
  let val = (initial || 0) / 2;
  const stars = [...el.querySelectorAll('.rs')], num = el.querySelector('.rv-num');
  const paint = v => {
    stars.forEach((s, i) => { s.querySelector('.rf').style.width = clamp(v - i, 0, 1) * 100 + '%'; });
    num.textContent = v ? fmtNumber(v, { maximumFractionDigits: 1 }) : '—';
    el.setAttribute('aria-valuenow', v);
  };
  const set = v => { val = v; paint(v); if(onChange) onChange(Math.round(v * 2)); };
  const at = e => {
    const s = e.target.closest('.rs');
    if(!s) return null;
    const r = s.getBoundingClientRect();
    return +s.dataset.i + (e.clientX - r.left < r.width / 2 ? .5 : 1);
  };
  el.addEventListener('pointermove', e => { const v = at(e); if(v !== null) paint(v); });
  el.addEventListener('pointerleave', () => paint(val));
  el.addEventListener('click', e => {
    if(e.target.closest('.rclr')){ set(0); return; }
    const v = at(e);
    if(v !== null) set(v === val ? 0 : v);   // clicking the current value clears it
  });
  el.addEventListener('keydown', e => {
    if(e.key === 'ArrowRight' || e.key === 'ArrowUp'){ e.preventDefault(); set(Math.min(10, val + .5)); }
    else if(e.key === 'ArrowLeft' || e.key === 'ArrowDown'){ e.preventDefault(); set(Math.max(0, val - .5)); }
  });
  paint(val);
  /** Digit shortcut: 1–9, 0 = 10; the same digit again adds a half point (8 → 8.5). */
  const digit = d => {
    const base = d === 0 ? 10 : d;
    set(val === base && base < 10 ? base + .5 : base);
  };
  return { get: () => Math.round(val * 2), digit };
}

/** Let digit keys rate inside a form, except while typing in a text field. */
export function bindRatingKeys(form, getRating){
  form.addEventListener('keydown', e => {
    if(!/^[0-9]$/.test(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = e.target.tagName, type = e.target.type;
    if(tag === 'TEXTAREA' || (tag === 'INPUT' && type !== 'checkbox' && type !== 'radio' && type !== 'button')) return;
    const r = getRating();
    if(!r) return;
    e.preventDefault();
    r.digit(+e.key);
  });
}

/** "Today" / "Yesterday" buttons next to a date input. */
export function dateChipsHTML(){
  return `<span class="date-chips"><button type="button" class="chip" data-days="0">${esc(t('form.today'))}</button><button type="button" class="chip" data-days="1">${esc(t('form.yesterday'))}</button></span>`;
}

export function bindDateChips(root, input){
  root.querySelectorAll('.date-chips [data-days]').forEach(b => {
    b.onclick = () => {
      const d = new Date();
      d.setDate(d.getDate() - +b.dataset.days);
      input.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
  });
}
