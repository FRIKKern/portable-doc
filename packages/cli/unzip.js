// SPDX-License-Identifier: Apache-2.0
// A small zip reader, zip.js's other side: the central directory, entries stored or deflated (node:zlib),
// each checked against its CRC32. Sizes are capped, so a zip bomb is refused rather than unpacked.

import zlib from 'node:zlib';
import { crc32 } from './zip.js';

const MB = 1024 * 1024;

/**
 * The entries of zip `bytes` (a Buffer) as { names, has(name), read(name) }; read gives an entry's bytes.
 * Throws an Error whose message says why, in words, when `bytes` is not a zip this reads (zip64, encrypted,
 * a method other than stored or deflate) or an entry unpacks past `maxEntry` bytes, or all read past `maxTotal`.
 */
export function unzip(bytes, { maxEntry = 64 * MB, maxTotal = 256 * MB, maxEntries = 20000 } = {}) {
  const u16 = (at) => bytes.readUInt16LE(at);
  const u32 = (at) => bytes.readUInt32LE(at);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (u32(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('it is not a zip file');
  const count = u16(end + 10);
  const size = u32(end + 12);
  const start = u32(end + 16);
  if (count === 0xffff || start === 0xffffffff) throw new Error('it is a zip64 file, which import does not read');
  if (count > maxEntries) throw new Error(`it holds ${count} entries, over the ${maxEntries} limit`);
  if (start + size > end) throw new Error('its zip directory is cut short');
  const entries = new Map();
  for (let p = start, k = 0; k < count; k++) {
    if (p + 46 > end || u32(p) !== 0x02014b50) throw new Error('its zip directory is damaged');
    const flags = u16(p + 8);
    const n = u16(p + 28);
    const name = bytes.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + n);
    entries.set(name, { flags, method: u16(p + 10), crc: u32(p + 16), packed: u32(p + 20), size: u32(p + 24), offset: u32(p + 42) });
    p += 46 + n + u16(p + 30) + u16(p + 32);
  }
  let spent = 0;
  function read(name) {
    const e = entries.get(name);
    if (!e) throw new Error(`it has no ${name}`);
    if (e.flags & 1) throw new Error(`${name} is encrypted`);
    if (e.size > maxEntry) throw new Error(`${name} unpacks to ${e.size} bytes, over the ${maxEntry} limit`);
    if (spent + e.size > maxTotal) throw new Error(`its entries unpack past the ${maxTotal} byte limit`);
    if (e.offset + 30 > bytes.length || u32(e.offset) !== 0x04034b50) throw new Error(`${name} is damaged`);
    const from = e.offset + 30 + u16(e.offset + 26) + u16(e.offset + 28);
    if (from + e.packed > bytes.length) throw new Error(`${name} is cut short`);
    const raw = bytes.subarray(from, from + e.packed);
    let data;
    if (e.method === 0) data = raw;
    else if (e.method === 8) {
      try {
        data = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(e.size, 1) });
      } catch {
        throw new Error(`${name} does not unpack to the ${e.size} bytes it says`);
      }
    } else throw new Error(`${name} is packed with method ${e.method}; import reads stored and deflate`);
    if (data.length !== e.size || crc32(data) !== e.crc) throw new Error(`${name} does not unpack to the bytes it says`);
    spent += e.size;
    return data;
  }
  return { names: [...entries.keys()], has: (name) => entries.has(name), read };
}
