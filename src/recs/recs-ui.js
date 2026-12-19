/**
 * Recommendation views: the "For you" dialog (toolbar), the same list under the watchlist, and the
 * "If you liked this" strip in a book's detail panel. Adding a film puts it on the watchlist.
 */
import { state, ui } from '../core/state.js';
import { esc } from '../core/util.js';
import { CatalogError } from '../data/catalog.js';
import { intlLocale, t } from '../i18n/index.js';
import { posterHTML } from '../shelf/poster.js';
import { ICON } from '../ui/icons.js';
import { modalHead, openModal } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { addRecToWatchlist, alsoLiked, dismiss, forYou } from './recommend.js';
import { openFilm } from '../detail/film-view.js';

const R = (k, p) => esc(t('recs.' + k, p));
const yearOf = m => (m.year ? ` <i>${m.year}</i>` : '');

/** "Because you loved A" / "You loved A and B" (names in gold when several favourites agree). HTML. */
function because(titles){
  const shown = titles.slice(0, 2), more = titles.length - shown.length;
  const quote = s => `“${esc(s)}”`;
  if(titles.length === 1) return esc(t('recs.because', { names: '\u0000' })).replace('\u0000', quote(shown[0]));
  const names = new Intl.ListFormat(intlLocale(), { style: 'long', type: 'conjunction' }).format(shown.map(() => '\u0001'));
  const parts = shown.map(s => `<em>${quote(s)}</em>`);
  let html = esc(t(more > 0 ? 'recs.becauseMore' : 'recs.becauseMany', { names: '\u0000', n: more }));
  html = html.replace('\u0000', esc(names));
  return html.replace(/\u0001/g, () => parts.shift());
}

const errorText = e => t(e instanceof CatalogError && e.code === 'offline' ? 'recs.offline' : 'recs.error');

/** The list into `box`. opts: { limit, onAdd } */
export async function fillRecs(box, opts = {}){
  box.innerHTML = `<p class="empty recs-wait">${R('loading')}</p>`;
  let res;
  try{ res = await forYou(20); }catch(e){ box.innerHTML = `<p class="empty">${esc(errorText(e))}</p>`; return; }
  if(!box.isConnected) return;
  if(!res.seeds){ box.innerHTML = `<p class="empty">${R('noSeeds')}</p>`; return; }
  const items = res.items.slice(0, opts.limit || 20);
  if(!items.length){ box.innerHTML = `<p class="empty">${R('none')}</p>`; return; }
  box.innerHTML = `<div class="recs-list">${items.map(({ movie: m, because: b }) => `
    <div class="rec-row" data-id="${m.id}">
      <button class="row-open" data-act="open" aria-label="${R('details', { title: m.title })}">
        <span class="thumb">${posterHTML(m, 0, 'w185', 40)}</span>
        <span class="rt"><b>${esc(m.title)}${yearOf(m)}</b>${m.originalTitle && m.originalTitle !== m.title ? `<i>${esc(m.originalTitle)}</i>` : ''}
          <small class="${b.length > 1 ? 'rec-multi' : ''}">${because(b)}</small></span></button>
      <span class="wl-acts"><button class="btn" data-act="add">+ ${R('add')}</button>
        <button class="wl-ic" data-act="no" aria-label="${R('dismiss')}" title="${R('dismiss')}">${ICON.close}</button></span>
    </div>`).join('')}</div>`;
  box.querySelectorAll('.rec-row').forEach(row => {
    const m = items.find(x => x.movie.id === +row.dataset.id).movie;
    row.querySelector('[data-act=add]').onclick = async e => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try{ await addRecToWatchlist(m); }catch(err){ btn.disabled = false; toast(errorText(err)); return; }
      row.classList.add('added');
      btn.textContent = '✓ ' + t('recs.added');
      toast(t('watchlist.addedToast', { title: m.title }));
      if(opts.onAdd) opts.onAdd(m);
    };
    row.querySelector('[data-act=open]').onclick = () => openFilm(m, { onChange: opts.onAdd });
    row.querySelector('[data-act=no]').onclick = () => {
      dismiss(m.id);
      row.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateX(20px)' }], { duration: 220 }).finished.then(() => row.remove());
    };
  });
}

/** "For you" dialog, from the toolbar. */
export function openRecs(){
  if(ui.carry || state.open || state.busy || ui.modal) return;
  const m = openModal(`${modalHead(t('recs.title'))}<div class="m-body"><p class="note-s recs-intro">${R('intro')}</p><div class="recs-box"></div></div>`);
  fillRecs(m.querySelector('.recs-box'));
}

/* ---------- "If you liked this" in the detail panel ---------- */

export const alsoLikedHTML = () => `<div class="block rv also"><div class="lbl">${R('alsoLiked')}</div><div class="al-strip"><p class="w-none">${R('loading')}</p></div></div>`;

/** opts.open(film): what a click on a poster does (default: the film view). */
export async function fillAlsoLiked(panel, f, opts = {}){
  const box = panel.querySelector('.also');
  if(!box) return;
  let list;
  try{ list = await alsoLiked(f, 8); }catch(e){ list = []; }
  if(!box.isConnected) return;
  if(!list.length){ box.remove(); return; }
  box.querySelector('.al-strip').innerHTML = list.map(m => `
    <div class="al" data-id="${m.id}">
      <button class="al-open" title="${esc(m.title)}${m.year ? ` (${m.year})` : ''}"><span class="al-p">${posterHTML(m, 0, 'w185', 76)}</span><span class="al-t">${esc(m.title)}</span></button>
      <button class="al-add" aria-label="${R('addHint', { title: m.title })}" title="${R('addHint', { title: m.title })}">+</button></div>`).join('');
  box.querySelectorAll('.al').forEach(tile => {
    const m = list.find(x => x.id === +tile.dataset.id), add = tile.querySelector('.al-add');
    tile.querySelector('.al-open').onclick = () => (opts.open || (x => openFilm(x)))(m);
    add.onclick = async () => {
      if(tile.classList.contains('added')) return;
      add.disabled = true;
      try{ await addRecToWatchlist(m); }catch(err){ add.disabled = false; toast(errorText(err)); return; }
      tile.classList.add('added');
      add.textContent = '✓';
      toast(t('watchlist.addedToast', { title: m.title }));
    };
  });
}
