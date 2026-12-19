/**
 * Posters: real TMDB images, or CSS-drawn placeholders (motif + palette) for the sample films.
 * Also picks a default spine colour from the poster.
 */
import { DEMO, TMDB_IMG } from '../config.js';
import { esc, lum } from '../core/util.js';
import { MOTIFS } from '../data/sample.js';
import { getLocale } from '../i18n/index.js';

/** i18n keys for the poster variants offered in the editor. */
export const POSTER_KIND_KEYS = { original: 'poster.original', localized: 'poster.localized', alternative: 'poster.alternative' };

/** Spine colour when a poster gives none (no poster, or its colours couldn't be read). */
const DEFAULT_COLOR = '#3a2a1c';

export function posterURL(p, size = 'w342'){
  if(!p || !p.path) return null;
  if(DEMO){   // the offline demo carries its posters as data URLs, in one or two sizes
    const im = DEMO.images;
    return im[size + p.path] || im['w342' + p.path] || im['w185' + p.path] || im['w92' + p.path] || null;
  }
  return TMDB_IMG + size + p.path;
}

/** A film without any poster still gets a calm placeholder. */
const placeholder = f => ({ m: MOTIFS[Math.abs(f.id || 0) % MOTIFS.length], p1: '#1c1712', p2: '#3a2a1c', p3: '#e8d6b0' });

/** size: TMDB image width for real posters (w185 thumbnails, w342 default, w780 for the open book). */
/** Any TMDB image (e.g. a streaming service's logo); the offline demo has them embedded. */
export const tmdbImage = (path, size = 'w92') => (DEMO ? (DEMO.images[size + path] || null) : TMDB_IMG + size + path);

/** shownPx: the width it is shown at, for thumbnails — lets the browser pick the 92 or 185 px file. */
export function posterHTML(f, idx, size, shownPx){
  const list = f.posters && f.posters.length ? f.posters : [placeholder(f)];
  const p = list[idx ?? f.posterIdx ?? 0] || list[0];
  if(p.path){
    /* Thumbnails (lists, search results) are shown at once and small: no lazy loading, and the
       92 px file where it is sharp enough (the 185 px one on sharp screens or bigger thumbnails). */
    if(shownPx && !DEMO){
      return `<div class="poster photo"><img src="${posterURL(p, 'w185')}" srcset="${posterURL(p, 'w92')} 92w, ${posterURL(p, 'w185')} 185w" sizes="${shownPx}px" alt="" decoding="async" draggable="false"></div>`;
    }
    return `<div class="poster photo"><img src="${posterURL(p, size)}" alt="" decoding="async" draggable="false"${size === 'w780' ? '' : ' loading="lazy"'}></div>`;
  }
  const localized = p.kind === 'localized';
  const title = localized ? f.title : f.originalTitle;
  return `<div class="poster m-${p.m}" style="--p1:${p.p1};--p2:${p.p2};--p3:${p.p3};${p.pt ? `--pt:${p.pt}` : ''}">
    <div class="p-art"></div><div class="p-kicker" lang="en">${esc((f.cast && f.cast[0]) || '')}</div>
    <div class="p-title" lang="${localized ? getLocale() : 'en'}">${esc(title)}</div><div class="p-credits"></div><div class="p-year">${f.year || ''}</div></div>`;
}

/** Default spine colour from the current poster (real posters: the colour sampled by ensurePosterColor). */
export function autoColor(f){
  const p = (f.posters || [])[f.posterIdx || 0];
  if(!p) return DEFAULT_COLOR;
  if(p.path) return p.color || DEFAULT_COLOR;
  const l1 = lum(p.p1);
  return l1 > .012 && l1 < .5 ? p.p1 : p.p2;
}

/* ---------- Colour from a real poster ---------- */

const sampled = new Map();   // poster path → Promise<hex | null>

/**
 * Make sure poster idx of a book has a sampled `color`. Resolves to the colour (or null when the
 * image can't be read, e.g. offline or blocked by CORS). Gives up after `timeout` ms.
 */
export async function ensurePosterColor(f, idx = f.posterIdx || 0, timeout = 3000){
  const p = (f.posters || [])[idx];
  if(!p || !p.path) return null;
  if(p.color) return p.color;
  /* Its own address: a copy of the same poster loaded by an <img> may sit in the cache without the
     CORS header, and reading that one fails (see corsImageURL in story-export.js). */
  if(!sampled.has(p.path)){
    const url = posterURL(p, 'w92');
    sampled.set(p.path, sampleColor(DEMO || !url ? url : url + '?cors=1'));
  }
  const color = await Promise.race([sampled.get(p.path), new Promise(r => setTimeout(() => r(null), timeout))]);
  if(color) p.color = color;
  return color;
}

/** Load a small copy of the image with CORS and read its pixels. */
function sampleColor(url){
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try{
        const w = 24, h = 36, c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, w, h);
        resolve(dominantBookColor(ctx.getImageData(0, 0, w, h).data));
      }catch(e){ resolve(null); }   // tainted canvas: no CORS
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * A cloth colour that belongs to the poster: the most prominent reasonably saturated hue,
 * toned down to the depth of a book binding (dark-to-mid, not neon, not black).
 */
export function dominantBookColor(px){
  const bins = new Map();
  for(let i = 0; i < px.length; i += 4){
    const [hh, s, l] = rgbToHsl(px[i], px[i + 1], px[i + 2]);
    if(l < .06 || l > .94) continue;
    const key = s < .12 ? 'grey' : Math.round(hh * 12) % 12;
    const weight = s < .12 ? .25 : s * (1 - Math.abs(l - .45));
    const b = bins.get(key) || { w: 0, r: 0, g: 0, bl: 0 };
    b.w += weight; b.r += px[i] * weight; b.g += px[i + 1] * weight; b.bl += px[i + 2] * weight;
    bins.set(key, b);
  }
  let best = null;
  for(const b of bins.values()) if(!best || b.w > best.w) best = b;
  if(!best || best.w === 0) return null;
  const [hh, s, l] = rgbToHsl(best.r / best.w, best.g / best.w, best.bl / best.w);
  return hslToHex(hh, Math.min(s, .55), Math.min(.42, Math.max(.16, l)));
}

function rgbToHsl(r, g, b){
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if(max === min) return [0, 0, l];
  const d = max - min, s = l > .5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToHex(h, s, l){
  const f = n => {
    const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l);
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
