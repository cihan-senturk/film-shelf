/**
 * Trailers: a YouTube player over everything (privacy-enhanced embed, no cookies until it plays),
 * and a lazy lookup for books saved before trailers were part of the film details.
 */
import { ICON } from '../ui/icons.js';
import { esc, mk } from '../core/util.js';
import { getMovie, isLive } from '../data/catalog.js';
import { t } from '../i18n/index.js';

/**
 * The film's trailer: { key, name } or null. Books from before trailers were stored get it from the
 * catalog once (`f.trailer` is then set, null meaning "there is none").
 */
export async function trailerOf(f){
  if(f.trailer !== undefined) return f.trailer;
  if(f.source !== 'tmdb' || !isLive()) return null;
  try{
    const m = await getMovie(f.id);
    if(!('trailer' in m)) return null;            // an answer from before trailers existed: ask again later
    f.trailer = m.trailer || null;
    if(m.imdbId && !f.imdbId) f.imdbId = m.imdbId;
  }catch(e){ return null; }
  return f.trailer;
}

export function playTrailer(trailer, title){
  if(!trailer) return;
  closeTrailer();
  const src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(trailer.key)}?autoplay=1&rel=0&modestbranding=1&playsinline=1`;
  const el = mk(`<div class="trailer" role="dialog" aria-modal="true" aria-label="${esc(t('trailer.aria', { title }))}">
    <div class="tr-box"><div class="tr-head"><span>${esc(title)}</span><button class="m-x" aria-label="${esc(t('common.close'))}">${ICON.close}</button></div>
      <div class="tr-frame"><iframe src="${src}" title="${esc(t('trailer.aria', { title }))}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>
    </div></div>`);
  document.body.appendChild(el);
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
  el.addEventListener('pointerdown', e => { if(e.target === el) closeTrailer(); });
  el.querySelector('.m-x').onclick = closeTrailer;
  el._esc = e => { if(e.key === 'Escape'){ e.preventDefault(); e.stopImmediatePropagation(); closeTrailer(); } };
  addEventListener('keydown', el._esc, true);
  el.querySelector('.m-x').focus();
}

export function closeTrailer(){
  const el = document.querySelector('.trailer');
  if(!el) return;
  removeEventListener('keydown', el._esc, true);
  el.remove();                                   // removing the iframe stops the video
}

export const trailerOpen = () => !!document.querySelector('.trailer');
