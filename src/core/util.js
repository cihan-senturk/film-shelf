/** Small DOM, math and text helpers with no app dependencies. */

export const $ = s => document.querySelector(s);

/** Escape text for safe insertion into HTML templates (user notes, titles…). */
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Build a single element from an HTML string. */
export const mk = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Today's date as YYYY-MM-DD in local time. */
export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Relative luminance of a #rrggbb color (WCAG). */
export function lum(hex){
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); });
  return .2126 * ch[0] + .7152 * ch[1] + .0722 * ch[2];
}

/** Spring easing via CSS linear(); falls back to a soft cubic-bezier where unsupported. z = damping ratio. */
export function spring(z){
  if(typeof CSS === 'undefined' || !CSS.supports('animation-timing-function', 'linear(0, 1)')) return 'cubic-bezier(.2,.9,.25,1)';
  const w = 6.4 / z, wd = w * Math.sqrt(1 - z * z), n = 64, pts = [];
  for(let i = 0; i <= n; i++){
    const t = i / n;
    pts.push(+(1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t))).toFixed(4));
  }
  pts[n] = 1;
  return `linear(${pts.join(', ')})`;
}
export const EASE_POS = spring(.86), EASE_ROT = spring(.7);

/** Commit the current animated values as inline styles, then cancel the animations (makes them interruptible). */
export function freeze(anims){
  anims.forEach(a => { try{ a.commitStyles(); }catch(e){} a.cancel(); });
  anims.length = 0;
}

export function fadeOut(el, ms){
  return el.animate([{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], { duration: ms, easing: 'ease-out', fill: 'forwards' }).finished;
}

/** Normalize text for search: lower-case (Turkish-aware), fold diacritics, strip punctuation. */
export const norm = s => s.toLocaleLowerCase('tr')
  .replace(/[çğıöşüâîû]/g, c => ({ 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' }[c]))
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/** How well a title matches an already-normalized query (0 = no match). */
export function matchScore(title, q){
  const t = norm(title);
  if(!q) return 0;
  if(t === q) return 100;
  if(t.startsWith(q)) return 80;
  const words = t.split(' ');
  if(q.split(' ').every(w => words.some(tw => tw.startsWith(w)))) return 60;
  if(t.includes(q)) return 40;
  return 0;
}

export function uuid(){
  if(window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
}
