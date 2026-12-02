// SPDX-License-Identifier: Apache-2.0
// A small zip reader, zip.js's other side: the central directory, entries stored or deflated (node:zlib),
// each checked against its CRC32. Sizes are capped so a zip bomb is refused, not inflated.

import zlib from 'node:zlib';
import { crc32 } from './zip.js';

// The caps: one entry's bytes once unpacked, all entries read together, and how many entries.
export const LIMITS = { entry: 64 * 1024 * 1024, total: 256 * 1024 * 1024, entries: 10000 };

const refuse = (why) => {
  throw Object.assign(new Error(why), { code: 'ZIP' });
};

/**
 * The entries of zip `bytes` (a Buffer) as { names, has(name), read(name) }: read gives an entry's bytes,
 * or undefined when there is none. Throws an Error with code 'ZIP' for a file that is not a zip it reads
 * (zip64, encrypted, another method, a bad CRC) or an entry past `limits`.
 */
export function unzip(bytes, limits = {}) {
  const cap = { ...LIMITS, ...limits };
  // The end record is in the last 22 bytes, or before a comment of up to 65535 bytes.
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 65535); at--) {
    if (bytes.readUInt32LE(at) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) refuse('not a zip file');
  const count = bytes.readUInt16LE(end + 10);
  const size = bytes.readUInt32LE(end + 12);
  const start = bytes.readUInt32LE(end + 16);
  if (count === 0xffff || start === 0xffffffff) refuse('a zip64 file, which import does not read');
  if (count > cap.entries) refuse(`more than ${cap.entries} entries`);
  if (start + size > end) refuse('its central directory is past its end');
  const entries = new Map();
  for (let at = start, i = 0; i < count; i++) {
    if (at + 46 > end || bytes.readUInt32LE(at) !== 0x02014b50) refuse('its central directory is broken');
    const nameLength = bytes.readUInt16LE(at + 28);
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    entries.set(name, {
      flags: bytes.readUInt16LE(at + 8),
      method: bytes.readUInt16LE(at + 10),
      crc: bytes.readUInt32LE(at + 16),
      packed: bytes.readUInt32LE(at + 20),
      size: bytes.readUInt32LE(at + 24),
      offset: bytes.readUInt32LE(at + 42),
    });
    at += 46 + nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  let total = 0;
  const read = (name) => {
    const e = entries.get(name);
    if (!e) return undefined;
    if (e.flags & 1) refuse(`${name} is encrypted`);
    if (e.size > cap.entry || total + e.size > cap.total) refuse(`${name} unpacks past the ${Math.round(cap.entry / 1048576)} MiB cap`);
    if (e.offset + 30 > bytes.length || bytes.readUInt32LE(e.offset) !== 0x04034b50) refuse(`${name} has no local header`);
    const from = e.offset + 30 + bytes.readUInt16LE(e.offset + 26) + bytes.readUInt16LE(e.offset + 28);
    if (from + e.packed > bytes.length) refuse(`${name} runs past the end of the file`);
    const body = bytes.subarray(from, from + e.packed);
    let data;
    if (e.method === 0) data = body;
    else if (e.method === 8) {
      try {
        // Never more than the size the directory gives, so a lying entry cannot inflate past the cap.
        data = zlib.inflateRawSync(body, { maxOutputLength: Math.max(1, e.size) });
      } catch {
        refuse(`${name} does not inflate to its size`);
      }
    } else refuse(`${name} is packed with method ${e.method}, not stored or deflate`);
    if (data.length !== e.size || crc32(data) !== e.crc) refuse(`${name} does not match its size and CRC`);
    total += e.size;
    return data;
  };
  return { names: [...entries.keys()], has: (name) => entries.has(name), read };
}
