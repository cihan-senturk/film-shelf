/**
 * Book spines: template geometry, markup and the title-fitting algorithm.
 *
 * Spine markup is sized in "design pixels" multiplied by --k, so the same HTML renders
 * the small spine on the shelf (k = 1) and the large one on the 3D book (k > 1).
 */
import { esc, lum, mk } from '../core/util.js';
import { getLocale } from '../i18n/index.js';
import { shownName } from '../library/books.js';

/** i18n keys for template names (editor). */
export const TEMPLATE_KEYS = { plain: 'spine.plain', bands: 'spine.bands', leather: 'spine.leather', label: 'spine.label' };

export const GOLD = '#e2c27c', DARK_INK = '#2a1d12';

/**
 * Spine artwork (img/spines, made by tools/spine-art.py): two variants per template. `mat` is the
 * cloth/leather as a light grey map, coloured by multiplying with the book colour; its alpha is the
 * book's outline. `foil` holds what keeps its own colour (gold bands, paper label, page edges).
 * Listed literally so the preview build can inline them.
 */
const SPINE_ART = {
  plain: [['img/spines/plain-0-mat.webp', 'img/spines/plain-0-foil.webp'], ['img/spines/plain-1-mat.webp', 'img/spines/plain-1-foil.webp']],
  bands: [['img/spines/bands-0-mat.webp', 'img/spines/bands-0-foil.webp'], ['img/spines/bands-1-mat.webp', 'img/spines/bands-1-foil.webp']],
  leather: [['img/spines/leather-0-mat.webp', 'img/spines/leather-0-foil.webp'], ['img/spines/leather-1-mat.webp', 'img/spines/leather-1-foil.webp']],
  label: [['img/spines/label-0-mat.webp', 'img/spines/label-0-foil.webp'], ['img/spines/label-1-mat.webp', 'img/spines/label-1-foil.webp']],
};

/** A word joiner after apostrophes keeps suffixes (Satürn’ün) on the same line when a title wraps. */
const noBreakAfterApostrophe = s => s.replace(/(['’])/g, '$1\u2060');

/** Absolute URL: a relative url() inside a CSS variable would resolve against the stylesheet, not the page. */
const abs = p => new URL(p, document.baseURI).href;

/** [material, foil] image URLs of a book's spine. */
export const spineArt = f => (SPINE_ART[f.template] || SPINE_ART.plain)[Math.abs(f.id || 0) % 2].map(abs);

/**
 * Title area of each template, as fractions of the artwork: tt = top, tl = length (along the spine),
 * tw = width (across), yb = distance of the year from the bottom.
 */
export function metrics(f){
  const H = f.H, T = f.T, r = Math.round;
  switch(f.template){
    case 'bands':   return { tt: r(H * .1), tl: r(H * .72) - 6, tw: T - 6, yb: r(H * .085) + 3 };
    case 'leather': return { tt: r(H * .165), tl: r(H * .66) - 4, tw: T - 7, yb: r(H * .055) };
    case 'label':   return { tt: r(H * .155), tl: r(H * .51), tw: Math.round(T * .82) - 2, yb: r(H * .07) };
    default:        return { tt: r(H * .055), tl: r(H * .79) - 8, tw: T - 6, yb: r(H * .05) };
  }
}

/** Gold foil or dark print, whichever contrasts better with the cloth (gold is preferred unless clearly worse). */
export function inkFor(color){
  const L = lum(color), cr = (a, b) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  return cr(L, lum(GOLD)) >= cr(L, lum(DARK_INK)) * .55 ? GOLD : DARK_INK;
}

/** The year's font size: 8.5px, smaller on thin spines so the four digits never spill over the edge. */
const YEAR_FS = 8.5;
export const yearSize = f => Math.min(YEAR_FS, Math.floor((f.T - 4) / 2.45 * 10) / 10);

/** A favourite (a viewing rated 9 or more) gets a silk ribbon; rewatches get one small dot per viewing. */
export const FAVOURITE = 18;   // ratings are stored 0–20
const MAX_DOTS = 5;
function marks(f){
  const views = f.views || [];
  let h = '';
  if(views.some(v => (v.rating || 0) >= FAVOURITE)) h += '<div class="sp-ribbon"></div>';
  if(views.length > 1) h += `<div class="sp-views">${'<i></i>'.repeat(Math.min(views.length, MAX_DOTS))}</div>`;
  return h;
}

/** Bands and leather print short titles in capitals; long titles stay in mixed case, which reads better on a narrow spine. */
const UPPER_MAX = 16;
export const isUpper = (f, text) => (f.template === 'bands' || f.template === 'leather') && text.length <= UPPER_MAX;

/** Language of the text on the spine, so text-transform: uppercase follows the right rules (I/İ). */
export const spineLang = f => f.spineName === 'title' ? getLocale() : f.spineName === 'english' ? 'en' : (f.originalLanguage || 'en');

export function spineHTML(f, k){
  const ink = inkFor(f.color), m = f.m, fit = f.fit;
  const [mat, foil] = spineArt(f);
  return `<div class="spine tpl-${f.template}${ink === GOLD ? ' ink-gold' : ''}" style="--c:${f.color};--ink:${ink};--k:${k};--tt:${m.tt};--tl:${m.tl};--tw:${m.tw};--yb:${m.yb};--fs:${fit.fs};--ls:${fit.ls};--fst:${fit.st || 100}%;--mat:url(${mat});--foil:url(${foil})">
    <div class="sp-mat"></div><div class="sp-foil"></div>${marks(f)}
    <div class="sp-title${fit.wrap ? ' wrap' : ''}${isUpper(f, f.spineTitle || shownName(f)) ? ' upper' : ''}" lang="${spineLang(f)}">${esc(noBreakAfterApostrophe(fit.text || f.spineTitle || shownName(f)))}</div>
    <div class="sp-year" style="font-size:calc(var(--k)*${yearSize(f)}px)">${f.year || ''}</div></div>`;
}

/**
 * Fit the title into the template's title area. Order of attempts:
 *   1. shrink at normal width  2. the font's real condensed width (wdth 87)  3. tighter letter-spacing
 *   4. two or three lines  5. last resort: cut with "…"
 * Text is measured horizontally in a hidden box — browsers report overflow of vertical text unreliably.
 */
export function fitTitle(el, f){
  let meas = document.getElementById('measure');
  if(!meas){
    meas = mk('<div id="measure" aria-hidden="true" style="position:absolute;left:-9999px;top:0;visibility:hidden;font-family:var(--serif);font-weight:700;line-height:1.08"></div>');
    document.body.appendChild(meas);
  }
  const text = el.textContent, tl = f.m.tl, tw = f.m.tw;
  const upper = isUpper(f, text);
  meas.style.textTransform = upper ? 'uppercase' : 'none';
  meas.lang = el.lang || getLocale();
  const setup = (fs, ls, wrap, st) => {
    Object.assign(meas.style, { fontSize: fs + 'px', letterSpacing: ls, fontStretch: st + '%', whiteSpace: wrap ? 'normal' : 'nowrap', width: wrap ? room + 'px' : 'auto' });
    meas.textContent = text;
  };
  /* Vertical text renders slightly longer than the same text measured horizontally: keep a safety margin. */
  const room = tl * .93;
  const line = (fs, ls, st) => { setup(fs, ls, false, st); return meas.scrollWidth <= room && fs * 1.08 <= tw; };
  const box = (fs, ls, st) => { setup(fs, ls, true, st); return meas.scrollWidth <= room + .5 && meas.offsetHeight <= tw + .5; };
  const apply = (fs, ls, wrap, st) => {
    el.style.setProperty('--fs', fs); el.style.setProperty('--ls', ls); el.style.setProperty('--fst', st + '%');
    el.classList.toggle('wrap', wrap);
    return { fs, ls, wrap, st };
  };
  const ls0 = upper ? '.05em' : '.01em';
  const fs0 = upper ? 14 : 15.5;
  for(let fs = fs0; fs >= 10.5; fs -= .5) if(line(fs, ls0, 100)) return apply(fs, ls0, false, 100);
  for(let fs = fs0; fs >= 9.5; fs -= .5) if(line(fs, ls0, 87)) return apply(fs, ls0, false, 87);
  for(const ls of ['0em', '-.02em']) if(line(9.5, ls, 87)) return apply(9.5, ls, false, 87);
  for(let fs = 11; fs >= 7; fs -= .5) if(box(fs, '0em', 87)) return apply(fs, '0em', true, 87);
  for(let fs = 9; fs >= 7.5; fs -= .5) if(line(fs, '-.02em', 87)) return apply(fs, '-.02em', false, 87);
  /* Last resort: the longest prefix that fits, plus "…" (the browser's vertical ellipsis is unreliable). */
  const fs = Math.min(8.5, tw / 1.15);
  let cut = text.length;
  while(cut > 1){
    setup(fs, '0em', false, 87);
    meas.textContent = text.slice(0, cut).trimEnd() + '…';
    if(meas.scrollWidth <= room) break;
    cut--;
  }
  const short = text.slice(0, cut).trimEnd() + '…';
  el.textContent = short;
  return { ...apply(fs, '0em', false, 87), text: short };
}
