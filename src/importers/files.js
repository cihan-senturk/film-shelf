/**
 * Reading exported files in the browser, without libraries: ZIP archives (stored or deflated
 * entries, via DecompressionStream) and CSV text (RFC 4180: quotes, commas and newlines in fields).
 */

/** The text files of a ZIP archive: Map(path → string). Only names accepted by `want` are extracted. */
export async function readZip(blob, want = () => true){
  const buf = new Uint8Array(await blob.arrayBuffer()), dv = new DataView(buf.buffer);
  /* The central directory is found through the "end of central directory" record at the end. */
  let eocd = -1;
  for(let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--){
    if(dv.getUint32(i, true) === 0x06054b50){ eocd = i; break; }
  }
  if(eocd < 0) throw new Error('not_zip');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map(), utf8 = new TextDecoder('utf-8');
  for(let n = 0; n < count; n++){
    if(dv.getUint32(p, true) !== 0x02014b50) throw new Error('bad_zip');
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = utf8.decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if(name.endsWith('/') || !want(name)) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = buf.subarray(start, start + size);
    let bytes;
    if(method === 0) bytes = data;
    else if(method === 8) bytes = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else continue;                                       // other compression methods: not used by exports
    out.set(name, utf8.decode(bytes));
  }
  return out;
}

/** CSV text → array of objects keyed by the header row. */
export function parseCSV(text){
  const rows = [];
  let row = [], field = '', q = false;
  text = text.replace(/^﻿/, '');
  for(let i = 0; i < text.length; i++){
    const c = text[i];
    if(q){
      if(c === '"'){ if(text[i + 1] === '"'){ field += '"'; i++; } else q = false; }
      else field += c;
    } else if(c === '"') q = true;
    else if(c === ','){ row.push(field); field = ''; }
    else if(c === '\n' || c === '\r'){
      if(c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if(row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if(field !== '' || row.length){ row.push(field); rows.push(row); }
  if(!rows.length) return [];
  const head = rows[0].map(h => h.trim());
  return rows.slice(1).map(r => Object.fromEntries(head.map((h, k) => [h, (r[k] ?? '').trim()])));
}
