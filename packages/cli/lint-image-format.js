// SPDX-License-Identifier: Apache-2.0
// image-format: an image in a format browsers and mail apps handle badly (BMP, TIFF, HEIC/HEIF), and a GIF
// heavy enough to slow a page, each named with the format to save it as. Off until lint.imageFormat is true.
// No file access, so the playground bundles it: a local GIF is weighed by `imageBytes(src)` (the CLI's,
// lint-image-file.js, reads inside the doc's folder only), a data: image by its MIME type and decoded size.

import { dataImageBytes, srcOf } from './lint-table-image.js';

/** The most kilobytes a GIF may weigh before image-format flags it, unless told otherwise. */
export const MAX_GIF_KB = 1024;

const PHOTO = 'WebP or JPEG';
// Each poorly supported format: its name, the endings and data: MIME types that mark it, and what to save it as.
const FORMATS = [
  { name: 'BMP', ends: ['bmp'], mimes: ['image/bmp', 'image/x-bmp', 'image/x-ms-bmp'], use: `PNG for a screenshot, or ${PHOTO} for a photo` },
  { name: 'TIFF', ends: ['tif', 'tiff'], mimes: ['image/tiff', 'image/tiff-fx'], use: `PNG for a scan or screenshot, or ${PHOTO} for a photo` },
  { name: 'HEIC', ends: ['heic', 'heif'], mimes: ['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence'], use: `${PHOTO} for a photo, or PNG for a screenshot` },
];

const isData = (src) => /^data:/i.test(src);
// A data: address's MIME type, lower case, or ''.
const mimeOf = (src) => (/^data:([^;,]*)/i.exec(src)?.[1] ?? '').trim().toLowerCase();
// An address's file ending, lower case, query and #fragment left out, or ''.
const endingOf = (src) => (/\.([a-z0-9]+)$/i.exec(src.split(/[?#]/)[0])?.[1] ?? '').toLowerCase();

/** The format `src` is in when browsers and mail apps handle it badly ({ name, use }), else null. */
export function poorFormat(src) {
  const mime = isData(src) ? mimeOf(src) : null;
  const ending = mime === null ? endingOf(src) : null;
  return FORMATS.find((f) => (mime !== null ? f.mimes.includes(mime) : f.ends.includes(ending))) ?? null;
}

const isGif = (src) => (isData(src) ? mimeOf(src) === 'image/gif' : endingOf(src) === 'gif');

/**
 * image-format: each image under `byPath` (path to block) in BMP, TIFF or HEIC/HEIF, by its address's ending or a
 * data: image's MIME type, and each GIF over `maxGifKB` kilobytes: a data: one by its decoded size, another by
 * `imageBytes(src)` (null: not weighed; web GIFs are never fetched). None unless `on` is true.
 */
export function imageFormatProblems(byPath, on, maxGifKB = MAX_GIF_KB, imageBytes, show = String) {
  if (on !== true) return [];
  const out = [];
  for (const [path, b] of byPath) {
    const src = srcOf(b);
    if (src === null) continue;
    const name = isData(src) ? 'the data: image' : `the image ${show(src)}`;
    const poor = poorFormat(src);
    if (poor) {
      out.push({ rule: 'image-format', path, message: `${name} is ${poor.name}, which most mail apps and some browsers cannot show; save it as ${poor.use}` });
      continue;
    }
    if (!isGif(src)) continue;
    const bytes = isData(src) ? dataImageBytes(src) : typeof imageBytes === 'function' ? imageBytes(src) : null;
    if (typeof bytes !== 'number' || bytes <= maxGifKB * 1024) continue;
    out.push({ rule: 'image-format', path, message: `${name} is a GIF of ${Math.round(bytes / 1024)} KB, more than ${maxGifKB} KB, so pages and email that show it load slowly; make it a short video, or a smaller image` });
  }
  return out;
}
