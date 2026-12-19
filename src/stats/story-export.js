/**
 * Turn a story card into a PNG of exactly its design size (1080×1920), identical to the screen.
 *
 * The card's HTML is drawn through an SVG <foreignObject>. An SVG used as an image may not load
 * anything from outside, so everything it needs travels inside it: the page's CSS rules, the font,
 * and every image (posters, spine artwork) as data URLs.
 */

const dataURLs = new Map();

/* TMDB's image server leaves the CORS header out when a request has no Origin (a plain <img>) but
   does not say the answer depends on it, so the browser may hand that header-less copy to a later
   CORS read and the read fails. A CORS read therefore asks for an address of its own. */
const corsImageURL = url => (/^https:\/\/image\.tmdb\.org\//.test(url) && !url.includes('?') ? url + '?cors=1' : url);

async function toDataURL(url){
  if(url.startsWith('data:')) return url;
  if(!dataURLs.has(url)){
    dataURLs.set(url, fetch(corsImageURL(url), { mode: 'cors' }).then(r => {
      if(!r.ok) throw new Error(`${r.status} ${url}`);
      return r.blob();
    }).then(b => new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = reject;
      fr.readAsDataURL(b);
    })));
  }
  return dataURLs.get(url);
}

/** Replace every url(...) in a CSS string by a data URL. */
async function inlineUrls(css, base){
  const urls = [...new Set([...css.matchAll(/url\((['"]?)([^'")]+)\1\)/g)].map(m => m[2]))].filter(u => !u.startsWith('data:') && !u.startsWith('#'));
  const map = new Map(await Promise.all(urls.map(async u => [u, await toDataURL(new URL(u, base).href).catch(() => '')])));
  return css.replace(/url\((['"]?)([^'")]+)\1\)/g, (m, q, u) => (map.has(u) ? `url("${map.get(u)}")` : m));
}

/** All CSS of the page, with fonts and images inlined. */
let cssCache = null;
async function pageCSS(){
  if(cssCache) return cssCache;
  const parts = [];
  for(const sheet of document.styleSheets){
    /* The source text, not cssRules: Chrome serializes a `font:` shorthand holding var() as empty values. */
    let text = '';
    try{ text = sheet.href ? await (await fetch(sheet.href)).text() : sheet.ownerNode.textContent; }catch(e){ continue; }
    parts.push(await inlineUrls(text, sheet.href || document.baseURI));
  }
  /* Variables declared on :root must reach the card inside the SVG too. */
  cssCache = parts.join('\n').replace(/:root\b/g, ':root, .story-export');
  return cssCache;
}

/** CSS as XML text: the SVG is an XML document, where a `<` in the CSS (`syntax: '<angle>'`) would open a tag. */
const xmlText = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export async function cardToBlob(card, width, height){
  const clone = card.cloneNode(true);
  clone.classList.add('still', 'on');
  clone.removeAttribute('aria-hidden');
  /* Final values for animated numbers, and images as data URLs. */
  clone.querySelectorAll('.yc-num').forEach(el => { el.textContent = el.dataset.f; });
  await Promise.all([...clone.querySelectorAll('img')].map(async img => { img.setAttribute('src', await toDataURL(img.src).catch(() => '')); img.removeAttribute('loading'); }));
  await Promise.all([...clone.querySelectorAll('[style*="url("]')].map(async el => el.setAttribute('style', await inlineUrls(el.getAttribute('style'), document.baseURI))));

  const css = await pageCSS();
  const html = new XMLSerializer().serializeToString(clone);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject x="0" y="0" width="100%" height="100%">
    <div xmlns="http://www.w3.org/1999/xhtml" class="story-export" style="width:${width}px;height:${height}px"><style>${xmlText(css)}</style>${html}</div>
  </foreignObject></svg>`;

  const img = new Image();
  img.decoding = 'sync';
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = () => reject(new Error('svg render'));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
  /* Give the embedded font a moment to be used by the image renderer. */
  await new Promise(r => setTimeout(r, 120));
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, width, height);
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/png'));
}
