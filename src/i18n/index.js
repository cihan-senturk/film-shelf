/**
 * Tiny i18n layer.
 *
 * - Strings live in per-language dictionaries (./tr.js, later ./en.js…), nested by feature.
 * - `t('detail.edit')` looks a key up; `{name}` placeholders are filled from params.
 * - A dictionary value may be a function for grammar that needs logic (plurals, ordinals).
 * - Static markup uses data-i18n / data-i18n-aria / data-i18n-placeholder / data-i18n-title attributes.
 */
import tr from './tr.js';

const DICTS = { tr };
let locale = 'tr';
let dict = DICTS[locale];

export const getLocale = () => locale;
/** BCP-47 tag for Intl APIs (e.g. 'tr-TR'). */
export const intlLocale = () => dict.$intl;

export function setLocale(code){
  if(!DICTS[code]) throw new Error(`Unknown locale: ${code}`);
  locale = code; dict = DICTS[code];
  document.documentElement.lang = code;
  applyStaticText();
}

export function t(key, params = {}){
  const value = key.split('.').reduce((o, k) => (o == null ? o : o[k]), dict);
  if(value == null){ console.warn('[i18n] missing key:', key); return key; }
  if(typeof value === 'function') return value(params);
  return value.replace(/\{(\w+)\}/g, (_, k) => (params[k] ?? ''));
}

/** Fill static markup from data-i18n* attributes. */
export function applyStaticText(root = document){
  root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-aria]').forEach(el => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
  root.querySelectorAll('[data-i18n-placeholder]').forEach(el => el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder)));
  root.querySelectorAll('[data-i18n-title]').forEach(el => el.setAttribute('title', t(el.dataset.i18nTitle)));
  document.title = t('app.pageTitle');      // also what search results show
}

/** Locale-aware formatting. Dates are stored as YYYY-MM-DD; noon avoids time-zone edge cases. */
export const fmtDate = (iso, opts = { day: 'numeric', month: 'long', year: 'numeric' }) =>
  new Date(iso + 'T12:00:00').toLocaleDateString(intlLocale(), opts);
export const fmtTime = d => d.toLocaleTimeString(intlLocale());
export const fmtNumber = (n, opts) => n.toLocaleString(intlLocale(), opts);
/** Ratings are stored as 1–20 (half stars); shown on a 0–10 scale. */
export const fmtScore = r => fmtNumber(r / 2, { maximumFractionDigits: 1 });
