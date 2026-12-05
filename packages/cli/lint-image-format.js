// SPDX-License-Identifier: Apache-2.0
// image-format: an image in a format browsers and mail apps handle badly (BMP, TIFF, HEIC, HEIF) or a GIF
// heavier than lint.maxGifKB, with the format to save it as. Off until lint.imageFormat is true. No file
// access, so the playground bundles it: a GIF is weighed by `imageBytes(src)` (lint-image-file.js gives the
// CLI's, a local file inside the doc's folder, never fetched) and a data: image by its MIME type and decoded size.

import { dataImageBytes, srcOf } from './lint-table-image.js';

/** The most kilobytes a GIF may weigh before image-format flags it, unless told otherwise. */
export const MAX_GIF_KB = 1024;

const PHOTO = 'save it as WebP or JPEG (PNG for a screenshot)';
// Each poorly supported format by file ending and data: MIME subtype: its name and the format to save it as.
const FORMATS = {
  bmp: ['a BMP', 'save it as PNG (WebP or JPEG for a photo)'],
  'x-ms-bmp': ['a BMP', 'save it as PNG (WebP or JPEG for a photo)'],
  tif: ['a TIFF', PHOTO],
  tiff: ['a TIFF', PHOTO],
  heic: ['a HEIC', PHOTO],
  heif: ['a HEIF', PHOTO],
};

// The format key of `src`: a data: image's MIME subtype, else the address's file ending, lower case.
function kindOf(src) {
  const data = /^data:image\/([a-z0-9.+-]+)/i.exec(src);
  if (data) return data[1].toLowerCase();
  if (/^data:/i.test(src)) return null;
  const end = /\.([a-z0-9]+)$/i.exec(src.replace(/[?#][\s\S]*$/, ''));
  return end ? end[1].toLowerCase() : null;
}

/**
 * image-format's problems for each image or figure under `byPath`: a BMP, TIFF, HEIC or HEIF (by its address's
 * ending or a data: MIME type), and a GIF whose `imageBytes(src)` (a data: image's decoded size) is over `maxGifKB`
 * kilobytes; none unless `on` is true.
 */
export function imageFormatProblems(byPath, { on, maxGifKB = MAX_GIF_KB, imageBytes } = {}, show = String) {
  const out = [];
  if (on !== true) return out;
  for (const [path, b] of byPath) {
    const src = srcOf(b);
    if (src === null) continue;
    const kind = kindOf(src);
    const name = /^data:/i.test(src) ? 'the data: image' : `the image ${show(src)}`;
    if (Object.hasOwn(FORMATS, kind ?? '')) {
      const [format, fix] = FORMATS[kind];
      out.push({ rule: 'image-format', path, message: `${name} is ${format}, which many browsers and mail apps cannot show; ${fix}` });
      continue;
    }
    if (kind !== 'gif') continue;
    const bytes = /^data:/i.test(src) ? dataImageBytes(src) : imageBytes ? imageBytes(src) : null;
    if (typeof bytes !== 'number' || bytes <= maxGifKB * 1024) continue;
    out.push({ rule: 'image-format', path, message: `${name} is a GIF of ${Math.round(bytes / 1024)} KB, more than ${maxGifKB} KB, so every page and email that shows it loads slower; use a short video, or a smaller image` });
  }
  return out;
}
