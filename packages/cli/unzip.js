// SPDX-License-Identifier: Apache-2.0
// A small zip reader, the other side of zip.js: the central directory, each entry stored or
// deflated (node:zlib), its CRC32 checked. Size limits refuse a zip bomb before it fills memory.

import zlib from 'node:zlib';
import { crc32 } from './zip.js';

export const LIMITS = Object.freeze({ entries: 10000, entry: 64 * 1024 * 1024, total: 256 * 1024 * 1024 });

const refuse = (message) => {
  throw new Error(message);
};

/**
 * The entries of zip `bytes` as { names, read(name) }: names in directory order, read giving an
 * entry's bytes (undefined for a name not there). Throws an Error with a plain message for bytes
 * that are not a zip, zip64, encrypted, an unknown method, a bad CRC, or past `limits`
 * (entries, bytes in one entry, bytes read in all).
 */
export function unzip(bytes, limits = LIMITS) {
  const { entries: maxEntries, entry: maxEntry, total: maxTotal } = { ...LIMITS, ...limits };
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at--) {
    if (bytes.readUInt32LE(at) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) refuse('not a zip file: no end of central directory');
  const count = bytes.readUInt16LE(end + 10);
  const size = bytes.readUInt32LE(end + 12);
  const start = bytes.readUInt32LE(end + 16);
  if (count === 0xffff || start === 0xffffffff) refuse('a zip64 file, which import does not read');
  if (count > maxEntries) refuse(`more than ${maxEntries} entries`);
  if (start + size > end) refuse('not a zip file: the central directory runs past its end');
  const found = new Map();
  let at = start;
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || bytes.readUInt32LE(at) !== 0x02014b50) refuse('not a zip file: a broken central directory');
    const nameLength = bytes.readUInt16LE(at + 28);
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    found.set(name, {
      flags: bytes.readUInt16LE(at + 8),
      method: bytes.readUInt16LE(at + 10),
      crc: bytes.readUInt32LE(at + 16),
      packed: bytes.readUInt32LE(at + 20),
      size: bytes.readUInt32LE(at + 24),
      offset: bytes.readUInt32LE(at + 42),
    });
    at += 46 + nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  let spent = 0;
  const read = (name) => {
    const e = found.get(name);
    if (!e) return undefined;
    if (e.flags & 1) refuse(`${name} is encrypted`);
    if (e.size > maxEntry || e.size > maxTotal - spent) refuse(`${name} unpacks past the size limit`);
    if (e.offset + 30 > start || bytes.readUInt32LE(e.offset) !== 0x04034b50) refuse(`not a zip file: ${name} has no local header`);
    const from = e.offset + 30 + bytes.readUInt16LE(e.offset + 26) + bytes.readUInt16LE(e.offset + 28);
    if (from + e.packed > start) refuse(`not a zip file: ${name} runs past its end`);
    const body = bytes.subarray(from, from + e.packed);
    let data;
    if (e.method === 0) data = body;
    else if (e.method === 8) {
      try {
        // Never more than the entry says it holds, so a bomb that lies about its size stops here.
        data = zlib.inflateRawSync(body, { maxOutputLength: Math.max(1, e.size) });
      } catch {
        refuse(`${name} does not unpack to the size it names`);
      }
    } else refuse(`${name} uses compression method ${e.method}, which import does not read`);
    if (data.length !== e.size || crc32(data) !== e.crc) refuse(`${name} does not match its checksum`);
    spent += data.length;
    return data;
  };
  return { names: [...found.keys()], read };
}
