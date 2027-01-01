// Storyline Review Tools: reads a .zip file (a published SCORM package), without any library.
// The central directory at the end of the zip lists the files; each file is sliced out of the zip and, if deflated,
// inflated with the browser's DecompressionStream, so a large package isn't read into memory all at once.
// Stored and deflated files are supported (what Storyline and most tools write); zip64 and encrypted zips aren't.
// Also runs in Node (18 or later), for the tests.
(function (root) {
  'use strict';

  const u8 = async (blob, start, end) => new Uint8Array(await blob.slice(start, end).arrayBuffer());
  const utf8 = new TextDecoder('utf-8');
  // Old zip tools write names in the DOS code page (flag bit 11 off). Storyline writes UTF-8; plain ASCII reads the same either way.
  const cp437 = new TextDecoder('ibm866');   // (close enough for the accented letters a file name might have)

  // A path inside the zip, made safe to serve: forward slashes, no leading slash, no "." or ".." parts
  function cleanPath(name) {
    const parts = [];
    for (const p of String(name).replace(/\\/g, '/').split('/')) {
      if (!p || p === '.') continue;
      if (p === '..') return null;
      parts.push(p);
    }
    return parts.join('/');
  }

  // { entries: [{ name, path, dir, method, size, compressedSize, crc, localOffset, encrypted }], directory: Uint8Array }
  async function readZip(blob) {
    const size = blob.size;
    if (size < 22) throw new Error('This file is too small to be a .zip.');
    const tailLen = Math.min(size, 22 + 65535);
    const tail = await u8(blob, size - tailLen, size);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 0x05 && tail[i + 3] === 0x06) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('This file isn’t a .zip (or it’s damaged).');
    const ev = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
    const count = ev.getUint16(eocd + 10, true), cdSize = ev.getUint32(eocd + 12, true), cdOffset = ev.getUint32(eocd + 16, true);
    if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new Error('This .zip uses the zip64 format (over 4 GB or 65,535 files), which isn’t supported.');
    if (cdOffset + cdSize > size) throw new Error('This .zip is damaged: its list of files is missing.');
    const directory = await u8(blob, cdOffset, cdOffset + cdSize);
    const dv = new DataView(directory.buffer, directory.byteOffset, directory.byteLength);
    const entries = [];
    let p = 0;
    for (let n = 0; n < count; n++) {
      if (p + 46 > directory.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error('This .zip is damaged: its list of files can’t be read.');
      const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true);
      const crc = dv.getUint32(p + 16, true), compressedSize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
      const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
      const localOffset = dv.getUint32(p + 42, true);
      const raw = directory.subarray(p + 46, p + 46 + nameLen);
      const name = (flags & 0x800 ? utf8 : /[\x80-\xff]/.test(String.fromCharCode(...raw)) ? cp437 : utf8).decode(raw);
      const dir = /[\\/]$/.test(name);
      entries.push({ name, path: cleanPath(name), dir, method, size: usize, compressedSize, crc, localOffset, encrypted: !!(flags & 1) });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return { blob, size, entries, directory };
  }

  // One file's contents, as a Blob
  async function entryBlob(zip, e) {
    if (e.encrypted) throw new Error('“' + e.name + '” is encrypted (password-protected), so it can’t be read.');
    const h = await u8(zip.blob, e.localOffset, e.localOffset + 30);
    const hv = new DataView(h.buffer, h.byteOffset, h.byteLength);
    if (h.length < 30 || hv.getUint32(0, true) !== 0x04034b50) throw new Error('This .zip is damaged: “' + e.name + '” can’t be found in it.');
    const start = e.localOffset + 30 + hv.getUint16(26, true) + hv.getUint16(28, true);
    const raw = zip.blob.slice(start, start + e.compressedSize);
    if (e.method === 0) return raw;
    if (e.method === 8) return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    throw new Error('“' + e.name + '” is compressed in a way that isn’t supported (method ' + e.method + ').');
  }

  const api = { readZip, entryBlob, cleanPath };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.__storylineReviewUnzip = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
