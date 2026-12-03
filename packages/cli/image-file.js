// SPDX-License-Identifier: Apache-2.0
// The width and height of an image file on disk, read from its header by image-size.js.

import fs from 'node:fs';
import { IMAGE_HEAD_BYTES, imageSize } from './image-size.js';

/** The size of the image file at `file`, from its first megabyte; null when the header is not one imageSize reads. Throws when the file cannot be read. */
export function fileImageSize(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const b = Buffer.alloc(Math.min(IMAGE_HEAD_BYTES, fs.fstatSync(fd).size));
    const n = fs.readSync(fd, b, 0, b.length, 0);
    return imageSize(b.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
}
