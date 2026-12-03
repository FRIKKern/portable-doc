// SPDX-License-Identifier: Apache-2.0
// The width and height of a PNG, JPEG, GIF or WebP image, read from its header bytes alone.
// No node: import and plain byte reads, so the playground bundles it for the browser too
// (image-file.js reads the header from a file on disk).

/** The header bytes read: enough for a JPEG whose size marker sits after a large EXIF or colour profile block. */
export const IMAGE_HEAD_BYTES = 1 << 20;

function ascii(b, at, text) {
  if (b.length < at + text.length) return false;
  for (let i = 0; i < text.length; i++) if (b[at + i] !== text.charCodeAt(i)) return false;
  return true;
}
const u16be = (b, at) => (b[at] << 8) | b[at + 1];
const u16le = (b, at) => b[at] | (b[at + 1] << 8);
const u24le = (b, at) => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16);
const u32be = (b, at) => b[at] * 0x1000000 + ((b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]);
const u32le = (b, at) => b[at + 3] * 0x1000000 + ((b[at + 2] << 16) | (b[at + 1] << 8) | b[at]);
const size = (type, width, height) => (width > 0 && height > 0 ? { type, width, height } : null);

function png(b) {
  if (b.length < 24 || !ascii(b, 1, 'PNG\r\n\x1a\n') || b[0] !== 0x89 || !ascii(b, 12, 'IHDR')) return null;
  return size('png', u32be(b, 16), u32be(b, 20));
}

function gif(b) {
  if (b.length < 10 || !(ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a'))) return null;
  return size('gif', u16le(b, 6), u16le(b, 8));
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
    if (SOF(m)) return i + 8 < b.length ? size('jpeg', u16be(b, i + 7), u16be(b, i + 5)) : null;
    const length = u16be(b, i + 2);
    if (length < 2) return null;
    i += 2 + length;
  }
  return null;
}

function webp(b) {
  if (b.length < 30 || !ascii(b, 0, 'RIFF') || !ascii(b, 8, 'WEBP')) return null;
  if (ascii(b, 12, 'VP8X')) return size('webp', 1 + u24le(b, 24), 1 + u24le(b, 27));
  if (ascii(b, 12, 'VP8L') && b[20] === 0x2f) {
    const bits = u32le(b, 21);
    return size('webp', (bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (ascii(b, 12, 'VP8 ') && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return size('webp', u16le(b, 26) & 0x3fff, u16le(b, 28) & 0x3fff);
  return null;
}

/** The size the header bytes `b` (a Uint8Array or Buffer) give: { type, width, height }, type png, jpeg, gif or webp; null for any other or a broken header. */
export const imageSize = (b) => png(b) ?? gif(b) ?? jpeg(b) ?? webp(b);

