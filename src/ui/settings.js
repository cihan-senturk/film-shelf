/** Settings: storage status, developer tools (until real data arrives), about / TMDB attribution. */
import { DEV, setPref } from '../core/prefs.js';
import { bookEls, cam, films, room, state, ui } from '../core/state.js';
import { esc } from '../core/util.js';
import { TEMPLATES, catalog } from '../data/sample.js';
import { SCHEMA, requestPersist, resetLibrary, scheduleSave, store } from '../db/store.js';
import { isDemo, isLive } from '../data/catalog.js';
import { fmtNumber, fmtTime, t } from '../i18n/index.js';
import { ROMAN, ROWS, caseOfRow, prep, wU } from '../library/books.js';
import { firstFit } from '../shelf/layout.js';
import { renderRoom } from '../shelf/room.js';
import { closeModal, confirmDialog, modalHead, openModal } from './modal.js';
import { toast } from './toast.js';
import { openImdbImport, openLetterboxdImport } from '../importers/import-ui.js';

/** Developer tool: fill this year with generated books until a second bookcase opens. */
export function fillYearForTest(){
  closeModal();
  let n = 0, k = 0;
  while(n < 260){
    const e = catalog[k++ % catalog.length];
    const f = {
      ...structuredClone(e), views: [{ date: `${room.year}-0${1 + k % 9}-1${k % 9}`, rating: 8 + k % 12, note: '' }],
      spineName: k % 3 ? 'title' : 'original', template: TEMPLATES[k % 4], posterIdx: k % 3, colorMode: 'auto', test: true,
    };
    prep(f);
    const spot = firstFit(wU(f));
    f.place = { year: room.year, row: spot.row, x: spot.x };
    films.push(f);
    n++;
    if(caseOfRow(spot.row) >= 1 && n > 8 && caseOfRow(spot.row) * ROWS + 1 < spot.row) break;
  }
  renderRoom(room.year, 0);
  scheduleSave();
  toast(room.cases > 1 ? t('settings.testFilledCase', { n, c: ROMAN[room.cases - 1] }) : t('settings.testFilled', { n }));
}

const fmtBytes = b => b < 1048576
  ? `${fmtNumber(Math.max(1, Math.round(b / 1024)))} KB`
  : `${fmtNumber(b / 1048576, { maximumFractionDigits: 1 })} MB`;

export async function openSettings(){
  if(ui.carry || state.open || state.busy || ui.modal) return;
  const live = films.filter(f => !f.deleted && f.place);
  const nViews = live.reduce((n, f) => n + f.views.length, 0);
  let usage = '—';
  try{
    if(navigator.storage && navigator.storage.estimate) usage = fmtBytes((await navigator.storage.estimate()).usage);
  }catch(e){ /* not available */ }
  const ok = store.mode === 'idb';
  const persistTxt = store.persisted === true ? `<span class="ok">${esc(t('settings.persistGranted'))}</span>`
    : store.persisted === false ? `<span class="warn">${esc(t('settings.persistDenied'))}</span> <button class="link" id="askPersist">${esc(t('settings.persistAsk'))}</button>`
    : `<span class="warn">${esc(t('settings.persistUnsupported'))}</span>`;
  const m = openModal(`${modalHead(t('settings.title'))}<div class="m-body">
    <div class="sec"><h3>${esc(t('settings.storage'))}</h3>
      <dl class="kv">
        <dt>${esc(t('settings.status'))}</dt><dd>${ok
          ? `<span class="ok">${esc(t('settings.statusOn'))}</span> (IndexedDB)`
          : `<span class="warn">${esc(t('store.off'))}</span> · ${esc(t('store.offHint'))}`}</dd>
        <dt>${esc(t('settings.library'))}</dt><dd>${esc(t('settings.libraryCount', { books: live.length, views: nViews }))}</dd>
        ${ok ? `<dt>${esc(t('settings.lastSave'))}</dt><dd>${store.lastSave ? fmtTime(store.lastSave) : '—'}</dd>
        <dt>${esc(t('settings.persist'))}</dt><dd>${persistTxt}<small>${esc(t('settings.persistHint'))}</small></dd>
        <dt>${esc(t('settings.usage'))}</dt><dd>${usage}</dd>` : ''}
        <dt>${esc(t('settings.dataSource'))}</dt><dd>${isDemo() ? `<span class="warn">${esc(t('settings.sourceDemo'))}</span>` : isLive() ? `<span class="ok">${esc(t('settings.sourceLive'))}</span>` : `<span class="warn">${esc(t('settings.sourceSample'))}</span>`}</dd>
        <dt>${esc(t('settings.dataVersion'))}</dt><dd>${esc(t('settings.schemaN', { n: SCHEMA }))}</dd>
      </dl>
      <p class="note-s">${esc(t('settings.localOnly'))}</p>
    </div>
    <div class="sec"><h3>${esc(t('settings.display'))}</h3>
      <label class="switch"><input type="checkbox" id="reduceMotion" ${state.reduced ? 'checked' : ''}><span>${esc(t('settings.reduceMotion'))}</span></label>
      ${hasSamples() ? `<div class="m-actions left"><button class="btn quiet" id="rmSamples">${esc(t('settings.removeSamples'))}</button></div>` : ''}
    </div>
    <div class="sec"><h3>${esc(t('settings.importTitle'))}</h3>
      <p class="note-s">${esc(t('settings.importText'))}</p>
      <div class="m-actions left"><button class="btn" id="impLb">${esc(t('settings.importLetterboxd'))}</button>
        <button class="btn" id="impImdb">${esc(t('settings.importImdb'))}</button></div>
    </div>
    ${DEV ? `<div class="sec"><h3>${esc(t('settings.devTools'))}</h3>
      <div class="m-actions left"><button class="btn quiet" id="fillTest">${esc(t('settings.fillTest'))}</button>
        <button class="btn quiet" id="rsSample">${esc(t('settings.resetSample'))}</button>
        <button class="btn danger" id="rsEmpty">${esc(t('settings.resetEmpty'))}</button></div>
    </div>` : ''}
    <div class="sec"><h3>${esc(t('settings.about'))}</h3>
      <div class="tmdb"><img class="tmdb-logo" src="img/tmdb-logo.svg" alt="The Movie Database (TMDB)" width="164" height="21">
      <p>${esc(t('settings.tmdbCredit'))}<br><i>This product uses the TMDB API but is not endorsed or certified by TMDB.</i></p></div>
    </div></div>`);
  const ask = m.querySelector('#askPersist');
  if(ask) ask.onclick = async () => { await requestPersist(); closeModal(true); openSettings(); };
  m.querySelector('#reduceMotion').onchange = e => { state.reduced = e.target.checked; setPref('reducedMotion', state.reduced); document.body.classList.toggle('reduced', state.reduced); };
  m.querySelector('#impLb').onclick = () => openLetterboxdImport();
  m.querySelector('#impImdb').onclick = () => openImdbImport();
  const rm = m.querySelector('#rmSamples');
  if(rm) rm.onclick = () => { closeModal(); removeSamples(); toast(t('settings.samplesRemoved')); };
  if(DEV){
    m.querySelector('#rsSample').onclick = () => confirmReset('sample');
    m.querySelector('#fillTest').onclick = fillYearForTest;
    m.querySelector('#rsEmpty').onclick = () => confirmReset('empty');
  }
}

const hasSamples = () => films.some(f => !f.deleted && f.place && f.source === 'sample');

/** Take the sample books off the shelves (the user's own books stay). */
export function removeSamples(){
  films.forEach((f, i) => {
    if(f.deleted || f.source !== 'sample' || f.test) return;
    f.deleted = true; f.place = null;
    if(bookEls[i]){ bookEls[i].remove(); bookEls[i] = undefined; }
  });
  renderRoom(room.year, cam.case || 0);
  scheduleSave();
}

/** First visit: start with an empty library, or keep the sample books for a look around. */
export function openWelcome(){
  if(ui.modal) return;
  const m = openModal(`<div class="m-head"><h2>${esc(t('welcome.title'))}</h2></div><div class="m-body welcome">
    <p>${esc(t('welcome.text'))}</p>
    <p class="note-s">${esc(t('welcome.sampleNote'))}</p>
    <div class="m-actions"><button class="btn quiet" id="wlSample">${esc(t('welcome.sample'))}</button>
      <button class="btn primary" id="wlEmpty">${esc(t('welcome.empty'))}</button></div>
    <p class="note-s">${esc(t('welcome.sampleHint'))}</p></div>`);
  m.querySelector('#wlSample').onclick = () => closeModal();
  m.querySelector('#wlEmpty').onclick = () => { closeModal(); removeSamples(); };
  setTimeout(() => m.querySelector('#wlEmpty').focus(), 40);
}

function confirmReset(kind){
  confirmDialog({
    title: t('settings.resetTitle'),
    message: t(kind === 'sample' ? 'settings.resetSampleMsg' : 'settings.resetEmptyMsg'),
    confirmLabel: t(kind === 'sample' ? 'settings.resetSampleOk' : 'settings.resetEmptyOk'),
    onConfirm: () => resetLibrary(kind),
  });
}
