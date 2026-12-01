/**
 * Optional context of a viewing: where (cinema, home, festival, open air, or own words) and with
 * whom (names). Shown folded in the forms; nothing of it appears anywhere unless it was filled in.
 */
import { ICON } from './icons.js';
import { films } from '../core/state.js';
import { esc } from '../core/util.js';
import { intlLocale, t } from '../i18n/index.js';

export const WHERE_PRESETS = ['cinema', 'home', 'festival', 'openair'];

/** Display text of a stored "where" (a preset key or the user's own words). */
export const whereLabel = w => (!w ? '' : WHERE_PRESETS.includes(w) ? t('where.' + w) : w);

/** "with Ayşe and Mert" */
export function withLabel(names){
  if(!names || !names.length) return '';
  return t('with.line', { names: new Intl.ListFormat(intlLocale(), { style: 'long', type: 'conjunction' }).format(names) });
}

/** One line for a viewing: "Cinema · with Ayşe and Mert" (empty when nothing was filled in). */
export const contextLine = v => [whereLabel(v.where), withLabel(v.with)].filter(Boolean).join(' · ');

/** Names used before, most frequent first (suggestions for "with whom"). */
function knownNames(){
  const count = new Map();
  films.forEach(f => !f.deleted && (f.views || []).forEach(v => (v.with || []).forEach(n => count.set(n, (count.get(n) || 0) + 1))));
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(e => e[0]);
}

let listId = 0;

export function contextHTML(v){
  const open = !!(v.where || (v.with && v.with.length));
  const id = 'ctx-names-' + (++listId);
  return `<details class="ctx"${open ? ' open' : ''}><summary>${esc(t('ctx.summary'))} <span class="opt">${esc(t('form.optional'))}</span></summary>
    <div class="ctx-in">
      <span class="lbl">${esc(t('ctx.where'))}</span>
      <div class="ctx-where">${WHERE_PRESETS.map(k => `<button type="button" class="chip" data-w="${k}">${esc(t('where.' + k))}</button>`).join('')}
        <button type="button" class="chip" data-w="other">${esc(t('where.other'))}</button>
        <input class="inp ctx-other" type="text" maxlength="40" placeholder="${esc(t('where.otherPlaceholder'))}" hidden></div>
      <span class="lbl">${esc(t('ctx.with'))}</span>
      <div class="ctx-with"><span class="ctx-names"></span><input class="ctx-name" type="text" maxlength="40" list="${id}" placeholder="${esc(t('with.placeholder'))}" autocomplete="off"></div>
      <datalist id="${id}">${knownNames().map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    </div></details>`;
}

/**
 * Wire the controls to viewing v. onChange(v) runs after every change (v.where / v.with updated;
 * empty values are removed so they never show up).
 */
export function bindContext(root, v, onChange){
  const box = root.querySelector('.ctx'), other = box.querySelector('.ctx-other'), nameInp = box.querySelector('.ctx-name');
  const set = (key, value) => {
    if(value === '' || (Array.isArray(value) && !value.length)) delete v[key]; else v[key] = value;
    onChange && onChange(v);
  };
  const markWhere = () => {
    const w = v.where || '', custom = !!w && !WHERE_PRESETS.includes(w);
    box.querySelectorAll('[data-w]').forEach(b => b.classList.toggle('on', b.dataset.w === w || (custom && b.dataset.w === 'other')));
    other.hidden = !custom && !other.dataset.open;
    if(custom && document.activeElement !== other) other.value = w;
  };
  box.querySelectorAll('[data-w]').forEach(b => {
    b.onclick = () => {
      const k = b.dataset.w;
      if(k === 'other'){
        other.dataset.open = '1'; other.hidden = false; other.focus();
        if(WHERE_PRESETS.includes(v.where)) set('where', other.value.trim());
      } else {
        delete other.dataset.open;
        set('where', v.where === k ? '' : k);          // a second click clears it
      }
      markWhere();
    };
  });
  other.oninput = () => set('where', other.value.trim());

  const names = () => v.with || [];
  const drawNames = () => {
    box.querySelector('.ctx-names').innerHTML = names().map((n, k) =>
      `<span class="ctx-chip">${esc(n)}<button type="button" data-k="${k}" aria-label="${esc(t('with.remove', { name: n }))}">${ICON.close}</button></span>`).join('');
    box.querySelectorAll('.ctx-chip button').forEach(b => { b.onclick = () => { set('with', names().filter((_, k) => k !== +b.dataset.k)); drawNames(); }; });
  };
  const addName = () => {
    const n = nameInp.value.replace(/,/g, ' ').trim().replace(/\s+/g, ' ');
    nameInp.value = '';
    if(!n || names().some(x => x.toLocaleLowerCase() === n.toLocaleLowerCase())) return;
    set('with', [...names(), n]);
    drawNames();
  };
  nameInp.addEventListener('keydown', e => {
    if(e.key === 'Enter' || e.key === ','){ e.preventDefault(); e.stopPropagation(); addName(); }
    else if(e.key === 'Backspace' && !nameInp.value && names().length){ set('with', names().slice(0, -1)); drawNames(); }
  });
  nameInp.addEventListener('change', () => { if(nameInp.value.trim()) addName(); });   // picked from the suggestions
  nameInp.addEventListener('blur', () => { if(nameInp.value.trim()) addName(); });
  markWhere();
  drawNames();
  return { flush: () => { if(nameInp.value.trim()) addName(); } };
}
