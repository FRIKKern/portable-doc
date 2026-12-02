// SPDX-License-Identifier: Apache-2.0
// A small zip reader, zip.js's other side: the central directory, entries stored or deflated (node:zlib),
// each checked against its CRC32. Sizes are capped, so a zip bomb is refused rather than inflated.

import zlib from 'node:zlib';
import { crc32 } from './zip.js';

/** The caps: entries in the directory, bytes one entry may inflate to, bytes all entries read may inflate to. */
export const LIMITS = { entries: 10000, entry: 64 * 1024 * 1024, total: 256 * 1024 * 1024 };

const refuse = (message) => {
  throw Object.assign(new Error(message), { code: 'BAD_ZIP' });
};

/**
 * The zip in `bytes` as { names, read(name) }: `names` every file entry's name, in directory order; `read` an entry's
 * bytes, or undefined when there is no such entry. A file that is not a zip, a zip64, an encrypted entry, a method
 * other than stored or deflate, a size past `limits` or a CRC that does not match throws, code BAD_ZIP.
 */
export function unzip(bytes, limits = LIMITS) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  // The end record is the last 22 bytes, unless a comment (up to 65535 bytes) follows it.
  let end = -1;
  for (let at = buf.length - 22; at >= Math.max(0, buf.length - 22 - 65535); at--) {
    if (buf.readUInt32LE(at) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) refuse('not a zip file: no end of central directory');
  const count = buf.readUInt16LE(end + 10);
  const size = buf.readUInt32LE(end + 12);
  const start = buf.readUInt32LE(end + 16);
  if (count === 0xffff || start === 0xffffffff) refuse('a zip64 file, which import does not read');
  if (count > limits.entries) refuse(`more than ${limits.entries} entries in the zip`);
  if (start + size > end) refuse('the zip is cut short: its central directory runs past its end');
  const entries = new Map();
  let at = start;
  for (let n = 0; n < count; n++) {
    if (at + 46 > end || buf.readUInt32LE(at) !== 0x02014b50) refuse('the zip is damaged: a central directory entry is missing');
    const nameLength = buf.readUInt16LE(at + 28);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLength);
    const entry = {
      flags: buf.readUInt16LE(at + 8),
      method: buf.readUInt16LE(at + 10),
      crc: buf.readUInt32LE(at + 16),
      packed: buf.readUInt32LE(at + 20),
      size: buf.readUInt32LE(at + 24),
      offset: buf.readUInt32LE(at + 42),
    };
    if (!name.endsWith('/')) entries.set(name, entry);
    at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  let total = 0;
  const read = (name) => {
    const e = entries.get(name);
    if (!e) return undefined;
    if (e.flags & 1) refuse(`${name} is encrypted`);
    if (e.method !== 0 && e.method !== 8) refuse(`${name} is packed with method ${e.method}; import reads stored and deflate`);
    if (e.size > limits.entry) refuse(`${name} would inflate to ${e.size} bytes, past the ${limits.entry} byte cap`);
    if (total + e.size > limits.total) refuse(`the zip would inflate past the ${limits.total} byte cap`);
    if (e.offset + 30 > buf.length || buf.readUInt32LE(e.offset) !== 0x04034b50) refuse(`the zip is damaged: ${name} has no local header`);
    const from = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28);
    if (from + e.packed > buf.length) refuse(`the zip is cut short: ${name} runs past its end`);
    const body = buf.subarray(from, from + e.packed);
    let data;
    try {
      // Never more than the size the directory gives: an entry that says it is small cannot inflate to more.
      data = e.method === 0 ? body : zlib.inflateRawSync(body, { maxOutputLength: Math.max(1, e.size) });
    } catch {
      refuse(`${name} cannot be inflated, or inflates past the size its zip gives`);
    }
    if (data.length !== e.size || crc32(data) !== e.crc) refuse(`the zip is damaged: ${name} does not match its size or CRC`);
    total += e.size;
    return data;
  };
  return { names: [...entries.keys()], read };
}
