// SPDX-License-Identifier: Apache-2.0
// The width and height of a PNG, JPEG, GIF or WebP image, read from its header bytes alone.

import fs from 'node:fs';

// Enough for a JPEG whose size marker sits after a large EXIF or colour profile block.
const HEAD = 1 << 20;

const ascii = (b, at, text) => b.length >= at + text.length && b.toString('latin1', at, at + text.length) === text;
const size = (type, width, height) => (width > 0 && height > 0 ? { type, width, height } : null);

function png(b) {
  if (b.length < 24 || !ascii(b, 1, 'PNG\r\n\x1a\n') || b[0] !== 0x89 || !ascii(b, 12, 'IHDR')) return null;
  return size('png', b.readUInt32BE(16), b.readUInt32BE(20));
}

function gif(b) {
  if (b.length < 10 || !(ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a'))) return null;
  return size('gif', b.readUInt16LE(6), b.readUInt16LE(8));
}

// A start-of-frame marker holds the size: C0 to CF, except DHT (C4), JPG (C8) and DAC (CC).
const SOF = (m) => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;

function jpeg(b) {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 3 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) {
      i++; // a fill byte before the marker
      continue;
    }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      i += 2; // a marker with no length
      continue;
    }
    if (m === 0xd9 || m === 0xda) return null; // end of image, or the scan starts with no frame seen
    if (SOF(m)) return i + 8 < b.length ? size('jpeg', b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)) : null;
    const length = b.readUInt16BE(i + 2);
    if (length < 2) return null;
    i += 2 + length;
  }
  return null;
}

function webp(b) {
  if (b.length < 30 || !ascii(b, 0, 'RIFF') || !ascii(b, 8, 'WEBP')) return null;
  if (ascii(b, 12, 'VP8X')) return size('webp', 1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3));
  if (ascii(b, 12, 'VP8L') && b[20] === 0x2f) {
    const bits = b.readUInt32LE(21);
    return size('webp', (bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (ascii(b, 12, 'VP8 ') && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return size('webp', b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff);
  return null;
}

/** The size the header bytes `b` (a Buffer) give: { type, width, height }, type png, jpeg, gif or webp; null for any other or a broken header. */
export const imageSize = (b) => png(b) ?? gif(b) ?? jpeg(b) ?? webp(b);

/** The size of the image file at `file`, from its first megabyte; null when the header is not one imageSize reads. Throws when the file cannot be read. */
export function fileImageSize(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const b = Buffer.alloc(Math.min(HEAD, fs.fstatSync(fd).size));
    const n = fs.readSync(fd, b, 0, b.length, 0);
    return imageSize(b.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
}
