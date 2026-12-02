// SPDX-License-Identifier: Apache-2.0
// A small zip reader, zip.js's other side: the central directory's entries, each stored or deflated
// (node:zlib), with caps on the entry count and the bytes unpacked so a zip bomb is refused.

import zlib from 'node:zlib';

export const MAX_ENTRIES = 10000;
export const MAX_BYTES = 256 * 1024 * 1024;

const refuse = (message) => {
  throw Object.assign(new Error(message), { code: 'BAD_ZIP' });
};

/**
 * The entries of the zip `bytes` (a Buffer) as a Map of name to a Buffer. Throws an error with code
 * BAD_ZIP when it is not a zip, uses a method other than stored or deflate, holds more than
 * `maxEntries` entries, or unpacks (or says it unpacks) to more than `maxBytes` in all.
 */
export function unzip(bytes, { maxEntries = MAX_ENTRIES, maxBytes = MAX_BYTES } = {}) {
  // The end record is the last thing in the file, after a comment of at most 65535 bytes.
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at--) {
    if (bytes.readUInt32LE(at) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) refuse('not a zip file');
  const count = bytes.readUInt16LE(end + 10);
  if (count > maxEntries) refuse(`more than ${maxEntries} entries`);
  let at = bytes.readUInt32LE(end + 16);
  const out = new Map();
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || bytes.readUInt32LE(at) !== 0x02014b50) refuse('its central directory is broken');
    const flags = bytes.readUInt16LE(at + 8);
    const method = bytes.readUInt16LE(at + 10);
    const packed = bytes.readUInt32LE(at + 20);
    const size = bytes.readUInt32LE(at + 24);
    const nameLength = bytes.readUInt16LE(at + 28);
    const skip = nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
    const local = bytes.readUInt32LE(at + 42);
    const name = bytes.toString(flags & 0x800 ? 'utf8' : 'latin1', at + 46, at + 46 + nameLength);
    at += 46 + skip;
    if (flags & 1) refuse(`${name} is encrypted`);
    total += size;
    if (total > maxBytes) refuse(`it unpacks to more than ${maxBytes} bytes`);
    if (local + 30 > bytes.length || bytes.readUInt32LE(local) !== 0x04034b50) refuse(`${name} has no local header`);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    if (start + packed > bytes.length) refuse(`${name} runs past the end of the file`);
    const body = bytes.subarray(start, start + packed);
    let data;
    if (method === 0) data = body;
    else if (method === 8) {
      // The size the directory gives is the cap: an entry that inflates past it is refused, not unpacked.
      try {
        data = zlib.inflateRawSync(body, { maxOutputLength: Math.max(1, size) });
      } catch {
        refuse(`${name} does not inflate to its ${size} bytes`);
      }
    } else refuse(`${name} uses zip method ${method}, not stored or deflate`);
    if (data.length !== size) refuse(`${name} does not unpack to its ${size} bytes`);
    if (!name.endsWith('/')) out.set(name, data);
  }
  return out;
}
