// SPDX-License-Identifier: Apache-2.0
// A small zip writer: each entry stored or deflated (node:zlib), with its CRC32, in the order given.
// `book` packs an EPUB with it; an EPUB needs its mimetype entry first and stored. The layout is zip-bytes.js.

import zlib from 'node:zlib';
import { bytesOf, crc32, zipBytes } from './zip-bytes.js';

export { crc32 };

/**
 * One zip file from `entries`, [{ name, data, store }]: data a Buffer or a string (UTF-8), name in ASCII.
 * An entry is deflated unless `store` is set or deflating would not make it smaller.
 */
export function zip(entries) {
  return Buffer.from(
    zipBytes(
      entries.map((entry) => {
        const data = bytesOf(entry.data);
        return { name: entry.name, data, packed: entry.store ? null : zlib.deflateRawSync(data) };
      }),
    ),
  );
}
