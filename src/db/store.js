/**
 * Persistence in IndexedDB.
 *
 * Two independent version numbers:
 *  - DB_VERSION: the database structure (object stores, indexes). Bump it when those change.
 *  - SCHEMA: the format of a book record. Bump it and add a MIGRATIONS entry when that changes.
 *
 * Everything is written in one transaction a moment after the last change, so a save is all or nothing.
 * Where storage is unavailable (e.g. a sandboxed iframe) the app keeps running in memory and says so.
 */
import { bookEls, films, room, watchlist } from '../core/state.js';
import { $ } from '../core/util.js';
import { t } from '../i18n/index.js';
import { ROWS, caseOfRow } from '../library/books.js';
import { renderRoom } from '../shelf/room.js';
import { closeModal } from '../ui/modal.js';
import { toast } from '../ui/toast.js';

export const DB_NAME = 'film-shelf', DB_VERSION = 1, SCHEMA = 1;
const SAVE_DELAY_MS = 300;

export const store = { db: null, mode: 'memory', persisted: null, lastSave: null, error: null };

const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

function idbOpen(){
  return new Promise((res, rej) => {
    let req;
    try{ req = indexedDB.open(DB_NAME, DB_VERSION); }catch(e){ rej(e); return; }
    req.onupgradeneeded = e => {
      const db = req.result;
      if(e.oldVersion < 1){
        const books = db.createObjectStore('books', { keyPath: 'uid' });
        books.createIndex('tmdbId', 'tmdbId');
        db.createObjectStore('meta', { keyPath: 'key' });
      }
      /* Future structure changes: if(e.oldVersion < 2){ ... } */
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
    req.onblocked = () => rej(new Error('blocked'));
  });
}

/** Record migrations: MIGRATIONS[n] turns a record of schema n-1 into schema n. */
const MIGRATIONS = {};

function migrate(rec){
  for(let v = (rec.schema || 1) + 1; v <= SCHEMA; v++) if(MIGRATIONS[v]) rec = MIGRATIONS[v](rec);
  rec.schema = SCHEMA;
  return rec;
}

/** True when a loaded record is older than SCHEMA (the library is then re-saved after loading). */
export const isOutdated = rec => (rec.schema || 1) < SCHEMA;

const PERSIST_KEYS = ['uid', 'id', 'source', 'test', 'title', 'originalTitle', 'originalLanguage', 'englishTitle', 'overview', 'year', 'runtime', 'cast', 'directors', 'genres', 'countries', 'tmdbRating', 'tmdbVotes', 'imdbId', 'trailer', 'posters', 'posterIdx',
  'spineName', 'spineTitle', 'template', 'colorMode', 'color', 'views', 'place', 'createdAt', 'updatedAt'];

export function toRecord(f){
  const r = { schema: SCHEMA, tmdbId: f.id };
  for(const k of PERSIST_KEYS) if(f[k] !== undefined) r[k] = structuredClone(f[k]);
  /* In memory rows are numbered continuously across a room's bookcases; on disk they are {year, case, row, x}. */
  if(f.place) r.place = { year: f.place.year, case: caseOfRow(f.place.row), row: f.place.row % ROWS, x: f.place.x };
  return r;
}

export function fromRecord(r){
  const f = { ...migrate(r) };
  delete f.tmdbId;
  delete f.schema;
  if(f.place) f.place = { year: f.place.year, row: (f.place.case || 0) * ROWS + f.place.row, x: f.place.x };
  return f;
}

export async function dbLoad(){
  store.db = await idbOpen();
  store.mode = 'idb';
  store.db.onversionchange = () => {
    store.db.close();
    store.mode = 'memory';
    updateSaveBadge();
    toast(t('store.otherTab'));
  };
  const tx = store.db.transaction(['books', 'meta']);
  const [books, meta, wl] = await Promise.all([reqP(tx.objectStore('books').getAll()), reqP(tx.objectStore('meta').get('app')), reqP(tx.objectStore('meta').get('watchlist'))]);
  return { books, meta, watchlist: (wl && wl.items) || [] };
}

let saveTimer = null, saving = Promise.resolve();

export function scheduleSave(){
  if(store.mode !== 'idb') return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, SAVE_DELAY_MS);
}

export function saveNow(){
  clearTimeout(saveTimer);
  saveTimer = null;
  if(store.mode !== 'idb') return Promise.resolve();
  const recs = films.filter(f => !f.deleted && f.place).map(toRecord);
  const wl = watchlist.map(({ T, H, m, fit, ...entry }) => entry);    // layout fields are recomputed on load
  saving = saving.then(() => new Promise((res, rej) => {
    const tx = store.db.transaction(['books', 'meta'], 'readwrite');
    const books = tx.objectStore('books');
    books.clear();
    recs.forEach(r => books.put(r));
    tx.objectStore('meta').put({ key: 'app', schema: SCHEMA, savedAt: new Date().toISOString(), count: recs.length });
    tx.objectStore('meta').put({ key: 'watchlist', items: structuredClone(wl) });     // films to watch: one small record
    tx.oncomplete = res;
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error || new Error('aborted'));
  })).then(() => { store.lastSave = new Date(); store.error = null; flashSaved(); })
    .catch(e => {
      store.error = e;
      console.error(e);
      toast(t('store.saveFailed', { error: (e && e.name) || '?' }));
      updateSaveBadge();
    });
  return saving;
}

/** Ask the browser not to evict our data under storage pressure. */
export async function requestPersist(){
  if(!(navigator.storage && navigator.storage.persist)){ store.persisted = null; return; }
  try{
    store.persisted = await navigator.storage.persisted();
    if(!store.persisted) store.persisted = await navigator.storage.persist();
  }catch(e){ store.persisted = false; }
}

export function updateSaveBadge(){
  const b = $('#saveBadge');
  const on = store.mode === 'idb';
  b.classList.toggle('off', !on);
  b.textContent = t(on ? 'store.saved' : 'store.off');
  b.title = on ? '' : t('store.offHint');
}

function flashSaved(){
  const b = $('#saveBadge');
  updateSaveBadge();
  b.classList.remove('flash');
  void b.offsetWidth;   // restart the CSS animation
  b.classList.add('flash');
}

/** kind: 'sample' brings the sample library back, 'empty' starts from nothing. */
export async function resetLibrary(kind){
  clearTimeout(saveTimer);
  saveTimer = null;
  if(store.mode === 'idb'){
    await saving.catch(() => {});
    await new Promise((res, rej) => {
      const tx = store.db.transaction(['books', 'meta'], 'readwrite');
      tx.objectStore('books').clear();
      tx.objectStore('meta').delete('watchlist');
      if(kind === 'sample') tx.objectStore('meta').delete('app');
      else tx.objectStore('meta').put({ key: 'app', schema: SCHEMA, savedAt: new Date().toISOString(), count: 0 });
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
    location.reload();
  } else {
    if(kind === 'sample'){ location.reload(); return; }
    closeModal();
    films.forEach((f, i) => { if(f.place){ f.deleted = true; f.place = null; if(bookEls[i]) bookEls[i].remove(); } });
    renderRoom(room.year);
  }
}

/** Flush a pending save when the tab is hidden or closed. */
export function initSaveHooks(){
  addEventListener('visibilitychange', () => { if(document.visibilityState === 'hidden' && saveTimer) saveNow(); });
  addEventListener('pagehide', () => { if(saveTimer) saveNow(); });
}
