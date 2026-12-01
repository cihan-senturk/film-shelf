/**
 * Small per-browser preferences (localStorage), and developer mode.
 * Storage may be unavailable (private mode, sandboxed previews): every access is guarded.
 */
const KEY = 'filmShelf.prefs';

function read(){
  try{ return JSON.parse(localStorage.getItem(KEY)) || {}; }catch(e){ return {}; }
}

export function getPref(name, fallback){
  const v = read()[name];
  return v === undefined ? fallback : v;
}

export function setPref(name, value){
  try{ localStorage.setItem(KEY, JSON.stringify({ ...read(), [name]: value })); }catch(e){ /* not persisted */ }
}

/** Developer tools (slow motion, test data) appear with ?dev in the URL. */
export const DEV = (() => {
  try{ return new URLSearchParams(location.search).has('dev'); }catch(e){ return false; }
})();
