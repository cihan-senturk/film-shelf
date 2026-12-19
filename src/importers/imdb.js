/**
 * IMDb import: reading the exported files, and finding each film on TMDB by its IMDb id
 * (exact), falling back to its title and year when the id is unknown to TMDB.
 */
import { findByImdb, getMovie } from '../data/catalog.js';
import { parseCSV, readZip } from './files.js';
import { matchOne } from './letterboxd.js';

/** CSV files (ratings, watchlist, lists), or a ZIP holding them: [{ name, rows }]. */
export async function readImdbFiles(fileList){
  const out = [];
  for(const file of fileList){
    if(/\.zip$/i.test(file.name) || file.type === 'application/zip'){
      for(const [name, text] of await readZip(file, n => /\.csv$/i.test(n))) out.push({ name, rows: parseCSV(text) });
    } else if(/\.csv$/i.test(file.name) || /csv|text/.test(file.type)){
      out.push({ name: file.name, rows: parseCSV(await file.text()) });
    }
  }
  return out;
}

/** { status, pick, candidates } like the Letterboxd matcher, so the shared review step can show it. */
export async function matchImdb(item){
  let id = null;
  try{ id = await findByImdb(item.imdbId); }
  catch(e){ if(!(e && e.code === 'not_found')) return { status: 'error', candidates: [] }; }   // not_found: older Worker
  if(id){
    try{
      const m = await getMovie(id);
      return { status: 'ok', pick: id, candidates: [{ id, title: m.title, originalTitle: m.originalTitle, year: m.year, posters: m.posters }] };
    }catch(e){ return { status: 'ok', pick: id, candidates: [{ id, title: item.name, originalTitle: item.originalName || item.name, year: item.year, posters: [] }] }; }
  }
  /* Not on TMDB under that id: try the title, as for Letterboxd (the original title as a second chance). */
  const byName = await matchOne(item);
  if(byName.status !== 'ok' && item.originalName && item.originalName !== item.name){
    const byOriginal = await matchOne({ ...item, name: item.originalName });
    if(byOriginal.status === 'ok') return byOriginal;
  }
  return byName;
}
