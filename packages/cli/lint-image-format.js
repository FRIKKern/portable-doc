// SPDX-License-Identifier: Apache-2.0
// lint's image-format rule: an image in a format browsers and mail apps handle badly (BMP, TIFF, HEIC, HEIF),
// or a GIF so large it slows every page and email that shows it. No file access, so the playground bundles
// it: a local GIF is weighed by `imageBytes(src)` (lint-image-file.js, inside the doc's folder only, never
// fetched), a data: image by its MIME type and decoded size.

import { dataImageBytes, srcOf } from './lint-table-image.js';

/** The most kilobytes a GIF may weigh before image-format flags it, unless told otherwise (lint.maxGifKB). */
export const MAX_GIF_KB = 1024;

// Each poorly supported format by its file ending or data: MIME type, with what is wrong with it.
const POOR = {
  bmp: ['BMP', 'is uncompressed and heavy, and many mail apps do not show it'],
  tif: ['TIFF', 'is heavy, and most browsers and mail apps do not show it'],
  heic: ['HEIC', 'is shown by few browsers and mail apps outside Apple\'s'],
  heif: ['HEIF', 'is shown by few browsers and mail apps outside Apple\'s'],
};
const ENDINGS = { bmp: 'bmp', dib: 'bmp', tif: 'tif', tiff: 'tif', heic: 'heic', heif: 'heif' };
const TYPES = { 'image/bmp': 'bmp', 'image/x-bmp': 'bmp', 'image/x-ms-bmp': 'bmp', 'image/tiff': 'tif', 'image/tiff-fx': 'tif', 'image/heic': 'heic', 'image/heic-sequence': 'heic', 'image/heif': 'heif', 'image/heif-sequence': 'heif', 'image/gif': 'gif' };

// The format of the image at `src`: its data: MIME type's, or its address's file ending's (query and #name aside).
function formatOf(src) {
  if (/^data:/i.test(src)) return TYPES[src.slice(5).split(/[;,]/)[0].trim().toLowerCase()] ?? null;
  const ending = /\.([a-z]+)$/i.exec(src.split(/[?#]/)[0]);
  if (!ending) return null;
  const end = ending[1].toLowerCase();
  return end === 'gif' ? 'gif' : ENDINGS[end] ?? null;
}

/**
 * image-format, when `on` (portable-doc.json lint.imageFormat): each image or figure under `byPath` (path to block)
 * whose address ends in .bmp, .tif, .tiff, .heic or .heif (a data: image by its MIME type), and each GIF over
 * `maxGifKB` kilobytes: a data: GIF by its decoded size, any other by `imageBytes(src)` (null: not weighed).
 */
export function imageFormatProblems(byPath, on, maxGifKB = MAX_GIF_KB, imageBytes = () => null, show = String) {
  const out = [];
  if (on !== true) return out;
  for (const [path, b] of byPath) {
    const src = srcOf(b);
    const format = src === null ? null : formatOf(src);
    if (format === null) continue;
    const data = /^data:/i.test(src);
    const name = data ? 'the data: image' : `the image ${show(src)}`;
    if (format !== 'gif') {
      const [label, why] = POOR[format];
      out.push({ rule: 'image-format', path, message: `${name} is ${label}, which ${why}; save it as PNG if it is a screenshot, or as WebP or JPEG if it is a photo` });
      continue;
    }
    const bytes = data ? dataImageBytes(src) : imageBytes(src);
    if (typeof bytes !== 'number' || bytes <= maxGifKB * 1024) continue;
    out.push({ rule: 'image-format', path, message: `${name} is a ${Math.round(bytes / 1024)} KB GIF, more than ${maxGifKB} KB, so every page and email that shows it loads slower; make it a short video, or a smaller image` });
  }
  return out;
}
