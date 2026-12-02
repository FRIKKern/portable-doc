// SPDX-License-Identifier: Apache-2.0
// The zip layout without node: CRC32 and the headers around bytes already packed. `zip.js` deflates
// with node:zlib and the playground with CompressionStream; both lay the file out here.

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

// A header of `size` bytes, little-endian: fields [[offset, value, 2 or 4 bytes]], the rest 0.
function header(size, fields) {
  const view = new DataView(new ArrayBuffer(size));
  for (const [at, v, n] of fields) n === 4 ? view.setUint32(at, v, true) : view.setUint16(at, v, true);
  return new Uint8Array(view.buffer);
}

/** An entry's data as bytes: a string as UTF-8. */
export const bytesOf = (data) => (data instanceof Uint8Array ? data : new TextEncoder().encode(String(data)));

/**
 * One zip file as a Uint8Array from `entries`, [{ name, data, packed }] in order: data the bytes,
 * packed their raw deflate or null. An entry is stored when packed is null or no smaller.
 */
export function zipBytes(entries) {
  const parts = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = new TextEncoder().encode(entry.name);
    const [method, body] = entry.packed && entry.packed.length < entry.data.length ? [8, entry.packed] : [0, entry.data];
    const crc = crc32(entry.data);
    // version needed 2.0, no flags, no extra field
    const local = header(30, [[0, 0x04034b50, 4], [4, 20, 2], [8, method, 2], [10, DOS_TIME, 2], [12, DOS_DATE, 2], [14, crc, 4], [18, body.length, 4], [22, entry.data.length, 4], [26, name.length, 2]]);
    // made by and needed 2.0; extra, comment, disk and attributes all 0
    const central = header(46, [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [10, method, 2], [12, DOS_TIME, 2], [14, DOS_DATE, 2], [16, crc, 4], [20, body.length, 4], [24, entry.data.length, 4], [28, name.length, 2], [42, offset, 4]]);
    parts.push(local, name, body);
    centrals.push(central, name);
    offset += 30 + name.length + body.length;
  }
  const size = centrals.reduce((n, p) => n + p.length, 0);
  const end = header(22, [[0, 0x06054b50, 4], [8, entries.length, 2], [10, entries.length, 2], [12, size, 4], [16, offset, 4]]);
  const all = [...parts, ...centrals, end];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) out.set(p, at), (at += p.length);
  return out;
}
