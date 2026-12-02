// SPDX-License-Identifier: Apache-2.0
// A small zip reader, the other side of zip.js: entries found through the central directory, each stored
// or deflated (node:zlib), its CRC32 checked. Limits on entries and sizes refuse a zip bomb.

import zlib from 'node:zlib';
import { crc32 } from './zip.js';

export const LIMITS = { entries: 10000, entry: 64 * 1024 * 1024, total: 256 * 1024 * 1024 };

/** The entries of zip `bytes` as a Map of name to bytes; throws an Error saying what is wrong. */
export function unzip(bytes, limits = LIMITS) {
  const fail = (why) => {
    throw new Error(`not a zip file this reader can open: ${why}`);
  };
  // The end record is the last 22 bytes, or sits before a comment of at most 65535 bytes.
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 65535); at--) {
    if (bytes.readUInt32LE(at) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) fail('no end of central directory');
  const count = bytes.readUInt16LE(end + 10);
  if (count === 0xffff || bytes.readUInt32LE(end + 16) === 0xffffffff) fail('zip64 is not read');
  if (count > limits.entries) fail(`more than ${limits.entries} entries`);
  const out = new Map();
  let total = 0;
  let at = bytes.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || bytes.readUInt32LE(at) !== 0x02014b50) fail('a broken central directory');
    const flags = bytes.readUInt16LE(at + 8);
    const method = bytes.readUInt16LE(at + 10);
    const crc = bytes.readUInt32LE(at + 16);
    const packed = bytes.readUInt32LE(at + 20);
    const size = bytes.readUInt32LE(at + 24);
    const nameLength = bytes.readUInt16LE(at + 28);
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const local = bytes.readUInt32LE(at + 42);
    at += 46 + nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
    if (flags & 1) fail(`${name} is encrypted`);
    if (size > limits.entry) fail(`${name} unpacks past ${limits.entry} bytes`);
    total += size;
    if (total > limits.total) fail(`the entries unpack past ${limits.total} bytes`);
    if (local + 30 > bytes.length || bytes.readUInt32LE(local) !== 0x04034b50) fail(`${name} has no local header`);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    if (start + packed > bytes.length) fail(`${name} runs past the end`);
    const body = bytes.subarray(start, start + packed);
    let data;
    if (method === 0) data = body;
    else if (method === 8) {
      try {
        // maxOutputLength stops the inflate at the size the directory gave, so a lying entry cannot grow.
        data = zlib.inflateRawSync(body, { maxOutputLength: Math.max(size, 1) });
      } catch {
        fail(`${name} does not inflate to its size`);
      }
    } else fail(`${name} uses method ${method}`);
    if (data.length !== size || crc32(data) !== crc) fail(`${name} fails its CRC32`);
    if (!name.endsWith('/')) out.set(name, data);
  }
  return out;
}
