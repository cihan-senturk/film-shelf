/** Film Shelf — entry point: load data, build the room, wire up input. */
import { bayEls, bookEls, cam, films, room, state, ui, watchlist } from './core/state.js';
import { CONFIG, TMDB_IMG, TMDB_IMG_DIRECT } from './config.js';
import { DEV } from './core/prefs.js';
import { $, todayISO } from './core/util.js';
import { dbLoad, fromRecord, initSaveHooks, isOutdated, requestPersist, saveNow, store, updateSaveBadge } from './db/store.js';
import { close, swap } from './detail/book3d.js';
import { openAddModal } from './forms/add.js';
import { openEditModal } from './forms/edit.js';
import { applyStaticText, t } from './i18n/index.js';
import { bayOfRow, prep } from './library/books.js';
import { initSearch } from './search/search.js';
import { applyCam, panBy, pannable, zoomOut, zoomTo } from './shelf/camera.js';
import { autoPlace, cancelCarry, initCarry } from './shelf/carry.js';
import { hitRow, repairAll } from './shelf/layout.js';
import { renderRoom, seedPlaces, wantTall } from './shelf/room.js';
import { initTouch } from './shelf/touch.js';
import { closeModal, initPointerTracking } from './ui/modal.js';
import { toast } from './ui/toast.js';
import { openStory } from './stats/story.js';
import { openRecs } from './recs/recs-ui.js';
import { fillYearForTest, openSettings, openWelcome } from './ui/settings.js';
import { goTo, nav, switchYear } from './years/years.js';

const FONT_FACES = ['700 12px Merriweather', 'italic 300 12px Merriweather', '400 16px Merriweather'];

async function init(){
  applyStaticText();
  /* Spine titles are fitted with the font's real metrics, so the font must be loaded first. */
  try{ await Promise.all(FONT_FACES.map(f => document.fonts.load(f))); }catch(e){ /* fall back to whatever is available */ }
  let loaded = null, outdated = false;
  try{
    const { books, meta, watchlist: wl } = await dbLoad();
    watchlist.push(...wl);
    outdated = books.some(isOutdated);
    /* A meta record means the user has data, even if the library is empty. */
    if(meta) loaded = books.map(fromRecord);
    if(meta && meta.savedAt) store.lastSave = new Date(meta.savedAt);
  }catch(e){
    store.mode = 'memory';
    store.error = e;
    console.warn('IndexedDB unavailable, running in memory:', e);
  }
  if(loaded){ films.length = 0; films.push(...loaded); }
  else seedPlaces();
  films.forEach(f => prep(f));
  const repaired = repairAll();
  layoutSearch();
  renderRoom(+todayISO().slice(0, 4));
  updateSaveBadge();
  if(store.mode === 'idb'){
    if(!loaded || outdated || repaired) await saveNow();   // first run, migrated records or repaired places
    await requestPersist();
  }
  if(!loaded && CONFIG.showWelcome) openWelcome();                                 // first visit: empty library or a look around?
}

/* Mouse wheel: in the overview, up = zoom into a bay. Zoomed in: pan; with nothing to pan, down = zoom out. */
let wheelAcc = 0, wheelTimer = 0;
function onWheel(e){
  if(ui.modal || state.open || state.busy || (e.target.closest && e.target.closest('.sres'))) return;
  e.preventDefault();
  clearTimeout(wheelTimer);
  wheelTimer = setTimeout(() => { wheelAcc = 0; }, 220);
  if(state.camMoving) return;
  if(!cam.zoomed && cam.tall){ if(pannable()) panBy(-e.deltaY); return; }   // tall bookcase: the wheel scrolls
  if(!cam.zoomed){
    wheelAcc += e.deltaY;
    if(wheelAcc < -40){
      wheelAcc = 0;
      const hit = hitRow(e.clientX, e.clientY);
      const bay = hit ? bayOfRow(hit.r) : bayEls.findIndex(b => { const r = b.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right; });
      zoomTo(bay >= 0 ? bay : 1, hit ? hit.r : undefined);
    }
    return;
  }
  if(ui.carry) return;
  if(pannable()){ panBy(-e.deltaY); return; }
  wheelAcc += e.deltaY;
  if(wheelAcc > 60){ wheelAcc = 0; zoomOut(); }
}

/**
 * The search box goes between the title and the toolbar buttons, centred on the screen when it can
 * be; with too little room between them it moves to its own line below (phones: always, by CSS).
 */
function layoutSearch(){
  const s = $('#search'), tl = document.querySelector('.corner.tl'), tr = document.querySelector('.corner.tr');
  s.style.left = s.style.width = s.style.transform = s.style.right = '';
  s.classList.remove('row2');
  if(innerWidth > 560){
    const left = tl.getBoundingClientRect().right + 20, right = tr.getBoundingClientRect().left - 20;
    if(right - left >= 240){
      const w = Math.min(400, right - left), cx = Math.min(Math.max(innerWidth / 2, left + w / 2), right - w / 2);
      Object.assign(s.style, { left: (cx - w / 2) + 'px', width: w + 'px', right: 'auto', transform: 'none' });
    } else s.classList.add('row2');
  }
  document.body.classList.toggle('search-row2', s.classList.contains('row2') || innerWidth <= 560);
}

/** A resize can cross the line between the wide and the tall bookcase: then the room is rebuilt. */
let resizeTimer = 0;
function onResize(){
  layoutSearch();
  clearTimeout(resizeTimer);
  if(state.open || ui.carry){ resizeTimer = setTimeout(onResize, 400); return; }
  if(wantTall() !== cam.tall){
    const bay = cam.zoomed ? cam.bay : null;
    renderRoom(room.year, cam.case || 0);
    if(bay !== null) zoomTo(bay);
    return;
  }
  applyCam(true);
}

function onKey(e){
  const typing = e.target.closest && e.target.closest('input, textarea, [contenteditable]');
  if(!ui.modal && !typing && !ui.carry && !state.open && (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'))){
    e.preventDefault(); $('#sq').focus(); $('#sq').select(); return;
  }
  if(!ui.modal && typing) return;
  if(!ui.modal && !ui.carry && !state.open && !state.busy && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'n'){
    e.preventDefault(); openAddModal(); return;
  }
  if(ui.modal){ if(e.key === 'Escape'){ e.preventDefault(); closeModal(); } return; }
  if(ui.carry){ if(e.key === 'Escape'){ e.preventDefault(); cancelCarry(); } return; }
  if(!state.open){
    if(state.busy) return;
    if(!cam.zoomed){
      if(e.key === 'ArrowRight' && nav.next){ e.preventDefault(); goTo(nav.next); }
      else if(e.key === 'ArrowLeft' && nav.prev){ e.preventDefault(); goTo(nav.prev); }
      return;
    }
    if(e.key === 'Escape'){ e.preventDefault(); zoomOut(); }
    else if(e.key === 'ArrowRight' && cam.bay < bayEls.length - 1){ e.preventDefault(); zoomTo(cam.bay + 1); }
    else if(e.key === 'ArrowLeft' && cam.bay > 0){ e.preventDefault(); zoomTo(cam.bay - 1); }
    return;
  }
  if(e.key === 'Escape'){ e.preventDefault(); close(); }
  else if(e.key === 'ArrowRight'){ e.preventDefault(); swap(1); }
  else if(e.key === 'ArrowLeft'){ e.preventDefault(); swap(-1); }
}

/** Developer toggle buttons bound to a boolean in `state`. */
function bindToggle(btn, key){
  btn.setAttribute('aria-pressed', state[key]);
  btn.addEventListener('click', () => { state[key] = !state[key]; btn.setAttribute('aria-pressed', state[key]); });
}

function wire(){
  document.body.classList.toggle('reduced', state.reduced);
  if(matchMedia('(pointer: coarse)').matches){
    document.querySelector('.corner.tl span').dataset.i18n = 'toolbar.taglineTouch';
    document.querySelector('.hint').dataset.i18n = 'hint.detailTouch';
  }
  $('#closeBtn').addEventListener('click', close);
  $('#addBtn').addEventListener('click', openAddModal);
  $('#autoBtn').addEventListener('click', autoPlace);
  $('#cancelAddBtn').addEventListener('click', cancelCarry);
  $('#backBtn').addEventListener('click', zoomOut);
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#summaryBtn').addEventListener('click', () => openStory());
  $('#recsBtn').addEventListener('click', () => openRecs());
  $('#navL button').addEventListener('click', () => goTo(nav.prev));
  $('#navR button').addEventListener('click', () => goTo(nav.next));
  /* A click on the bare wall zooms out. */
  document.querySelector('.room').addEventListener('click', e => {
    if(e.target.classList.contains('room') && !ui.carry && performance.now() - ui.lastCarryEnd > 350) zoomOut();
  });
  addEventListener('wheel', onWheel, { passive: false });
  addEventListener('keydown', onKey);
  addEventListener('resize', onResize);
  if(DEV){ $('#tgSlow').hidden = false; bindToggle($('#tgSlow'), 'slow'); }
  initCarry();
  initTouch();
  initSearch();
  initPointerTracking();
  initSaveHooks();
}

/**
 * An image the Worker couldn't deliver (Worker down, or not yet updated with /v1/img) is asked
 * from TMDB directly, once. Error events don't bubble, hence the capture phase.
 */
function fallBackToDirectImages(){
  if(TMDB_IMG === TMDB_IMG_DIRECT) return;
  document.addEventListener('error', e => {
    const img = e.target;
    if(!(img instanceof HTMLImageElement) || img.dataset.direct) return;
    const src = img.getAttribute('src') || '';
    if(!src.startsWith(TMDB_IMG)) return;
    img.dataset.direct = '1';
    const set = img.getAttribute('srcset');
    if(set) img.setAttribute('srcset', set.split(TMDB_IMG).join(TMDB_IMG_DIRECT));
    img.src = TMDB_IMG_DIRECT + src.slice(TMDB_IMG.length);
  }, true);
}
fallBackToDirectImages();

/**
 * Posters that failed while an older service worker was in charge (one that broke with a full
 * storage quota) stay broken on the page; once the new one takes over, ask for them once more.
 */
function retryBrokenPosters(){
  document.querySelectorAll('img').forEach(img => {
    if(!img.complete || img.naturalWidth || !/image\.tmdb\.org|\/v1\/img\//.test(img.currentSrc || img.src)) return;
    delete img.dataset.direct;
    const src = img.getAttribute('src'), set = img.getAttribute('srcset');
    img.removeAttribute('srcset'); img.src = '';
    if(set) img.setAttribute('srcset', set);
    img.src = src;
  });
}

function registerServiceWorker(){
  if(!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol) || window.__FILM_SHELF_PREVIEW__) return;
  /* A new version takes over in the background (sw.js skips waiting); this page still runs the old
     code, so offer a reload. Not on the very first install, when there was no previous version. */
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    retryBrokenPosters();
    if(hadController) toast(t('app.updated'), { label: t('app.reload'), fn: () => location.reload() }, 60000);
  });
  navigator.serviceWorker.register('./sw.js').catch(e => console.warn('Service worker not registered:', e));
}

/* Handle for automated tests and console debugging. Not part of the app's API. */
window.__filmShelf = {
  films, watchlist, bookEls, bayEls, state, ui, cam, room, store,
  openAddModal, openEditModal, openSettings, switchYear, zoomTo, zoomOut, fillYearForTest, saveNow,
};

wire();
init().then(registerServiceWorker);
