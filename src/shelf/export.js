/**
 * Export a year's bookcases as one large picture, sharp enough that every spine title can be read
 * when zoomed in. The room is redrawn on a canvas at several times its screen size (text stays
 * crisp at any scale), from the same layout the shelves use on screen.
 */
import { bookEls, caseEls, films, room } from '../core/state.js';
import { downloadBlob, sharePicture } from '../ui/share.js';
import { fmtNumber, t } from '../i18n/index.js';
import { shownName } from '../library/books.js';
import { toast } from '../ui/toast.js';
import { CASE_ART } from './rig.js';
import { FAVOURITE, GOLD, inkFor, isUpper, spineArt, spineLang, yearSize } from './spine.js';

const MAX_SCALE = 3.5;          // output pixels per design pixel
const MAX_WIDTH = 11000;        // keep the file and the canvas within reason for multi-bookcase rooms
const MARGIN = 90;              // design pixels around the bookcases
const CAPTION = 70;
const QUALITY = .9;

const images = new Map();
function loadImage(src){
  if(!images.has(src)){
    images.set(src, new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('image: ' + src));
      img.src = src;
    }));
  }
  return images.get(src);
}

/** Position of an element in the room strip, in design pixels (independent of the camera). */
function offsetIn(el, root){
  let x = 0, y = 0;
  for(let n = el; n && n !== root; n = n.offsetParent){ x += n.offsetLeft; y += n.offsetTop; }
  return { x, y };
}

const roundRect = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };

/** The room as one big JPEG: downloaded, or (mode 'share') handed to the share sheet. */
export async function exportRoomImage(mode = 'download'){
  toast(t('export.working'), null, 60000);
  try{
    const blob = await renderRoomImage();
    const name = `${t('app.fileName')}-${room.year}.jpg`;
    const size = fmtNumber(blob.size / 1048576, { maximumFractionDigits: 1 });
    if(mode === 'share'){
      const how = await sharePicture(blob, name, t('export.shareText', { year: room.year }));
      if(how === 'shared' || how === 'cancelled') toast(t(how === 'shared' ? 'share.done' : 'share.cancelled'));
      else if(how === 'downloaded') toast(t('export.done', { size }));
      return;
    }
    downloadBlob(blob, name);
    toast(t('export.done', { size }));
  }catch(e){
    console.error(e);
    toast(t('export.failed'));
  }
}

/** Draw the current room (all its bookcases) and return a JPEG blob. */
export async function renderRoomImage(){
  const strip = document.getElementById('strip');
  const cases = caseEls.filter(Boolean);
  const first = offsetIn(cases[0], strip), last = cases[cases.length - 1], lastAt = offsetIn(last, strip);
  const roomW = lastAt.x + last.offsetWidth - first.x, roomH = last.offsetHeight;
  const W0 = roomW + MARGIN * 2, H0 = roomH + MARGIN * 2 + CAPTION;
  const S = Math.min(MAX_SCALE, MAX_WIDTH / W0);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W0 * S); canvas.height = Math.round(H0 * S);
  const ctx = canvas.getContext('2d');
  ctx.scale(S, S);
  ctx.translate(MARGIN - first.x, MARGIN - first.y);

  /* Room: the same warm darkness as the app. */
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const bg = ctx.createRadialGradient(canvas.width / 2, canvas.height * .4, 0, canvas.width / 2, canvas.height * .4, canvas.width * .7);
  bg.addColorStop(0, '#2b1d13'); bg.addColorStop(.55, '#150e09'); bg.addColorStop(1, '#070504');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();

  const art = await loadImage(new URL(CASE_ART.src, document.baseURI).href);
  /* The bookcase is made of slices of the artwork (one for the wide case, many for the tall one).
     Draw them with their shadow, then once more without it so no shadow falls on a neighbouring slice. */
  for(const shadow of [true, false]){
    for(const c of cases){
      const p = offsetIn(c, strip);
      ctx.save();
      if(shadow){ ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 40 * S; ctx.shadowOffsetY = 26 * S; }
      for(const sl of c.querySelectorAll('.slice')){
        const [sx, sy, sw, sh] = sl.dataset.s.split(',').map(Number);
        ctx.drawImage(art, sx, sy, sw, sh, p.x + sl.offsetLeft, p.y + sl.offsetTop, sl.offsetWidth - 1, sl.offsetHeight - 1);
      }
      ctx.restore();
    }
  }

  /* Bookends, then books (in shelf order, so neighbours overlap naturally). */
  for(const be of strip.querySelectorAll('.bookend')){
    const p = offsetIn(be, strip);
    drawBookend(ctx, p.x, p.y, be.offsetHeight, be.querySelector('.be-base').style.left);
  }
  for(let i = 0; i < bookEls.length; i++){
    const el = bookEls[i], f = films[i];
    if(!el || !f || f.deleted || !f.place) continue;
    const p = offsetIn(el, strip);
    await drawBook(ctx, f, p.x, p.y + el.offsetHeight, S, +el.style.getPropertyValue('--lit') || 1);
  }

  for(const c of cases){
    const p = offsetIn(c, strip), plate = c.querySelector('.plate');
    drawPlate(ctx, p.x + parseFloat(plate.style.left), p.y + parseFloat(plate.style.top), plate.textContent);
  }

  /* Caption under the bookcases. */
  const n = films.filter(f => !f.deleted && f.place && f.place.year === room.year).length;
  ctx.fillStyle = '#cdbd9f';
  ctx.font = '400 26px Merriweather, Georgia, serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(`${t('app.title')} · ${room.year} · ${t('years.filmCount', { n })}`, first.x + roomW / 2, first.y + roomH + MARGIN * .55 + CAPTION / 2);

  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/jpeg', QUALITY));
}

/** One spine, drawn like the shelf: coloured cloth, foil, marks, title, year; leaning and lit. */
async function drawBook(ctx, f, x, bottom, S, lit){
  const T = f.T, H = f.H, m = f.m, fit = f.fit;
  const [matSrc, foilSrc] = spineArt(f);
  const [mat, foil] = await Promise.all([loadImage(matSrc), loadImage(foilSrc)]);

  /* The spine at output resolution on its own canvas. */
  const w = Math.max(1, Math.round(T * S)), h = Math.max(1, Math.round(H * S));
  const sp = document.createElement('canvas');
  sp.width = w; sp.height = h;
  const c = sp.getContext('2d');
  c.fillStyle = f.color; c.fillRect(0, 0, w, h);
  c.globalCompositeOperation = 'multiply'; c.drawImage(mat, 0, 0, w, h);
  c.globalCompositeOperation = 'destination-in'; c.drawImage(mat, 0, 0, w, h);
  c.globalCompositeOperation = 'source-over'; c.drawImage(foil, 0, 0, w, h);
  c.scale(S, S);

  const ink = inkFor(f.color);
  if((f.views || []).some(v => (v.rating || 0) >= FAVOURITE)) drawRibbon(c, T, H);
  if(f.views.length > 1) drawDots(c, T, H - m.yb - 12, Math.min(f.views.length, 5), ink);

  /* Title: reads bottom to top, lines stacked left to right, like the CSS version. */
  const lang = spineLang(f);
  let text = fit.text || f.spineTitle || shownName(f);
  if(isUpper(f, f.spineTitle || shownName(f))) text = text.toLocaleUpperCase(lang);
  const fs = fit.fs, ls = parseFloat(fit.ls) || 0;
  c.save();
  c.translate(T / 2, m.tt + m.tl / 2);
  c.rotate(-Math.PI / 2);
  c.font = `700 ${fs}px Merriweather, Georgia, serif`;
  c.fontStretch = (fit.st || 100) < 100 ? 'semi-condensed' : 'normal';
  c.letterSpacing = `${ls * fs}px`;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillStyle = f.template === 'label' ? '#2b2015' : ink;
  if(f.template !== 'label'){ c.shadowColor = ink === GOLD ? 'rgba(0,0,0,.7)' : 'rgba(0,0,0,.45)'; c.shadowOffsetY = -.6; c.shadowBlur = ink === GOLD ? 1.2 : 0; }
  const lines = fit.wrap ? wrapLines(c, text, m.tl) : [text];
  const lh = fs * 1.08;
  lines.forEach((ln, k) => c.fillText(ln, 0, -lines.length * lh / 2 + lh * (k + .5), m.tl));
  c.restore();

  /* Year. */
  c.font = `700 ${yearSize(f)}px Merriweather, Georgia, serif`;
  c.fontStretch = 'semi-condensed';
  c.letterSpacing = '0px';
  c.textAlign = 'center'; c.textBaseline = 'alphabetic';
  c.fillStyle = ink;
  c.fillText(String(f.year || ''), T / 2, H - m.yb - 1.5);

  /* Filters are applied on small canvases: on the full-size picture they would be very slow. */
  const pad = Math.ceil(12 * S);
  const shadow = document.createElement('canvas');
  shadow.width = w + pad * 2; shadow.height = h + pad * 2;
  const sc = shadow.getContext('2d');
  sc.filter = `blur(${5 * S}px)`;
  sc.fillStyle = 'rgba(12,6,2,.6)';
  sc.fillRect(pad + 3 * S, pad + 7 * S, w, h - 6 * S);
  const lighted = document.createElement('canvas');
  lighted.width = w; lighted.height = h;
  const lc = lighted.getContext('2d');
  lc.filter = `brightness(${lit})`;
  lc.drawImage(sp, 0, 0);

  /* Place it: lean around the bottom corner, cast shadow, then the lit spine. */
  ctx.save();
  const a = (f.lean || 0) * Math.PI / 180;
  const ox = a > 0 ? x + T : a < 0 ? x : x + T / 2;
  ctx.translate(ox, bottom); ctx.rotate(a); ctx.translate(-ox, -bottom);
  ctx.drawImage(shadow, x - pad / S, bottom - H - pad / S, shadow.width / S, shadow.height / S);
  ctx.drawImage(lighted, x, bottom - H, T, H);
  ctx.restore();
}

function wrapLines(c, text, max){
  const words = text.split(' '), lines = [];
  let cur = '';
  for(const w of words){
    const next = cur ? cur + ' ' + w : w;
    if(cur && c.measureText(next).width > max){ lines.push(cur); cur = w; }
    else cur = next;
  }
  if(cur) lines.push(cur);
  return lines;
}

function drawRibbon(c, T, H){
  const w = 3.6, x = T - 2.5 - w, h = H * .24;
  const g = c.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, '#5e0d13'); g.addColorStop(.45, '#b8343a'); g.addColorStop(1, '#7a141b');
  c.fillStyle = g;
  c.beginPath(); c.moveTo(x, 0); c.lineTo(x + w, 0); c.lineTo(x + w, h); c.lineTo(x + w / 2, h * .86); c.lineTo(x, h); c.closePath(); c.fill();
}

function drawDots(c, T, bottom, n, ink){
  const d = 2.6, gap = 2, total = n * d + (n - 1) * gap;
  c.fillStyle = ink; c.globalAlpha = .85;
  for(let k = 0; k < n; k++){ c.beginPath(); c.arc(T / 2 - total / 2 + d / 2 + k * (d + gap), bottom - d / 2, d / 2, 0, Math.PI * 2); c.fill(); }
  c.globalAlpha = 1;
}

function drawBookend(ctx, x, y, h, baseLeft){
  const g = ctx.createLinearGradient(x, 0, x + 7, 0);
  g.addColorStop(0, '#6f5122'); g.addColorStop(.4, '#e6c47e'); g.addColorStop(.7, '#a67e3b'); g.addColorStop(1, '#654a1e');
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 8; ctx.shadowOffsetX = 3;
  ctx.fillStyle = g; roundRect(ctx, x, y, 7, h, [3, 3, 0, 0]); ctx.fill();
  ctx.restore();
  const bg = ctx.createLinearGradient(0, y + h - 5, 0, y + h);
  bg.addColorStop(0, '#e6c47e'); bg.addColorStop(1, '#8a6630');
  ctx.fillStyle = bg;
  ctx.fillRect(x + (parseFloat(baseLeft) || 0), y + h - 5, 30, 5);
}

function drawPlate(ctx, cx, cy, label){
  ctx.save();
  ctx.font = '700 17px Merriweather, Georgia, serif';
  ctx.letterSpacing = '4.8px';
  const w = ctx.measureText(label).width + 44, h = 32;
  const g = ctx.createLinearGradient(0, cy - h / 2, 0, cy + h / 2);
  g.addColorStop(0, '#ecd08e'); g.addColorStop(.55, '#b98d45'); g.addColorStop(1, '#8b672d');
  ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 2; ctx.shadowOffsetY = 1;
  ctx.fillStyle = g; roundRect(ctx, cx - w / 2, cy - h / 2, w, h, 2); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#3a2a12'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, cx + 2.4, cy + 1);
  ctx.restore();
}
