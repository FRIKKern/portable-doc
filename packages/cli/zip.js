// SPDX-License-Identifier: Apache-2.0
// A small zip writer: each entry stored or deflated (node:zlib), with its CRC32, in the order given,
// and its reader. `book` packs an EPUB with it; an EPUB needs its mimetype entry first and stored.

import zlib from 'node:zlib';

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** The CRC32 of `bytes`, as zip writes it. */
export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Every entry gets one fixed time, 1980-01-01 00:00, so the same input packs to the same bytes.
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

/**
 * One zip file from `entries`, [{ name, data, store }]: data a Buffer or a string (UTF-8), name in UTF-8
 * (flagged so when it is not ASCII, as zip readers then read it).
 * An entry is deflated unless `store` is set or deflating would not make it smaller.
 */
export function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data), 'utf8');
    const name = Buffer.from(entry.name, 'utf8');
    const flags = name.length === entry.name.length ? 0 : 0x800; // bit 11: the name is UTF-8
    const packed = entry.store ? null : zlib.deflateRawSync(data);
    const [method, body] = packed && packed.length < data.length ? [8, packed] : [0, data];
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed: 2.0
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28); // no extra field
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // made by: 2.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42); // extra, comment, disk, attributes: all 0
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

// Caps on what unzip inflates, so a small zip from someone else that inflates to gigabytes is named, not run out of memory on.
export const ENTRY_CAP_MB = 64;
export const TOTAL_CAP_MB = 256;
const MB = 1024 * 1024;

/**
 * The entries of zip `bytes` (a Buffer) in the order they sit in the file, found through its central
 * directory: [{ name, method, data }], data inflated. Throws an Error saying what is wrong with a zip it cannot read,
 * including an entry that inflates past ENTRY_CAP_MB, or entries that together pass TOTAL_CAP_MB.
 */
export function unzip(bytes) {
  let end = bytes.length - 22;
  while (end >= 0 && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip file');
  const out = [];
  let total = 0;
  let at = bytes.readUInt32LE(end + 16);
  for (let n = bytes.readUInt16LE(end + 10); n > 0; n--) {
    if (at + 46 > end || bytes.readUInt32LE(at) !== 0x02014b50) throw new Error('its central directory is broken');
    const [method, crc, size, nameLength] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 16), bytes.readUInt32LE(at + 20), bytes.readUInt16LE(at + 28)];
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const local = bytes.readUInt32LE(at + 42);
    if (local + 30 > end || bytes.readUInt32LE(local) !== 0x04034b50) throw new Error(`${name}: its local header is missing`);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    if (start + size > end) throw new Error(`${name}: its data runs past the end`);
    if (method !== 0 && method !== 8) throw new Error(`${name}: compression method ${method}; only stored and deflated are read`);
    const room = Math.min(ENTRY_CAP_MB * MB, TOTAL_CAP_MB * MB - total);
    const past = () => (room < ENTRY_CAP_MB * MB ? `${name}: the zip inflates past ${TOTAL_CAP_MB} MB in all` : `${name}: inflates past ${ENTRY_CAP_MB} MB`);
    let data;
    try {
      data = method === 8 ? zlib.inflateRawSync(bytes.subarray(start, start + size), { maxOutputLength: Math.max(room, 1) }) : Buffer.from(bytes.subarray(start, start + size));
    } catch (error) {
      throw new Error(error.code === 'ERR_BUFFER_TOO_LARGE' ? past() : `${name}: its data does not inflate`);
    }
    if (data.length > room) throw new Error(past());
    total += data.length;
    if (crc32(data) !== crc) throw new Error(`${name}: its CRC32 does not match`);
    out.push({ name, method, data, offset: local });
    at += 46 + nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  return out.sort((a, b) => a.offset - b.offset).map(({ name, method, data }) => ({ name, method, data }));
}
