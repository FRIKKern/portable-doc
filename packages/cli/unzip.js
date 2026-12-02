// SPDX-License-Identifier: Apache-2.0
// A small zip reader, the other side of zip.js: the central directory, entries stored or deflated
// (node:zlib), each checked by its CRC32. Size limits refuse a zip bomb: an entry, and all read
// together, may not unpack past `maxEntry` and `maxTotal` bytes. `import` reads a .docx with it.

import zlib from 'node:zlib';
import { crc32 } from './zip.js';

const MB = 1024 * 1024;

/**
 * The entries of the zip `bytes` as { names, has(name), read(name) }: read gives the entry's bytes,
 * unpacked when asked. Throws an Error with plain words for a file that is not a zip, uses ZIP64 or
 * encryption, has a damaged entry, or unpacks past the limits.
 */
export function unzip(bytes, { maxEntries = 10000, maxEntry = 64 * MB, maxTotal = 256 * MB } = {}) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('it is not a zip file');
  const count = buf.readUInt16LE(end + 10);
  const size = buf.readUInt32LE(end + 12);
  let at = buf.readUInt32LE(end + 16);
  if (count === 0xffff || at === 0xffffffff) throw new Error('it is a ZIP64 file, which import does not read');
  if (count > maxEntries) throw new Error(`it holds ${count} entries, more than ${maxEntries}`);
  if (at + size > end) throw new Error('its zip directory is damaged');
  const entries = new Map();
  for (let k = 0; k < count; k++) {
    if (at + 46 > end || buf.readUInt32LE(at) !== 0x02014b50) throw new Error('its zip directory is damaged');
    const nameLength = buf.readUInt16LE(at + 28);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLength);
    entries.set(name, {
      flags: buf.readUInt16LE(at + 8),
      method: buf.readUInt16LE(at + 10),
      crc: buf.readUInt32LE(at + 16),
      packed: buf.readUInt32LE(at + 20),
      size: buf.readUInt32LE(at + 24),
      offset: buf.readUInt32LE(at + 42),
    });
    at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  let total = 0;
  const read = (name) => {
    const e = entries.get(name);
    if (!e) throw new Error(`it has no ${name}`);
    if (e.flags & 1) throw new Error(`${name} is encrypted`);
    if (e.size > maxEntry || total + e.size > maxTotal) throw new Error(`${name} unpacks past the size limit`);
    if (e.offset + 30 > buf.length || buf.readUInt32LE(e.offset) !== 0x04034b50) throw new Error(`${name} is damaged`);
    const start = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28);
    if (start + e.packed > buf.length) throw new Error(`${name} is cut short`);
    const body = buf.subarray(start, start + e.packed);
    let data;
    if (e.method === 0) data = body;
    else if (e.method === 8) {
      try {
        // The declared size can lie, so the unpacking itself stops at the limit too.
        data = zlib.inflateRawSync(body, { maxOutputLength: Math.max(1, Math.min(maxEntry, maxTotal - total)) });
      } catch (error) {
        throw new Error(error?.code === 'ERR_BUFFER_TOO_LARGE' || error instanceof RangeError ? `${name} unpacks past the size limit` : `${name} is damaged`);
      }
    } else throw new Error(`${name} is packed with method ${e.method}, which import does not read`);
    if (data.length !== e.size || crc32(data) !== e.crc) throw new Error(`${name} is damaged`);
    total += data.length;
    return data;
  };
  return { names: [...entries.keys()], has: (name) => entries.has(name), read };
}
