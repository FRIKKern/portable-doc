// SPDX-License-Identifier: Apache-2.0
// check's image-size check and images --fix: an image whose declared width and height disagree with its
// picture, so the page stretches it or blows it up. No file access, so the playground can bundle it:
// `sizeOf(src)` gives a picture's { width, height } or null (check reads local files, lint-image-file.js).

import { eachBlock } from './block-walk.js';
import { srcOf } from './lint-table-image.js';

/** The rules image-size reports. */
export const IMAGE_SIZE_RULES = ['image-ratio', 'image-upscaled'];
// How far a declared ratio may stray from its file's, and how many times the file's width it may be shown at.
const RATIO_SLACK = 0.02;
const MAX_UPSCALE = 2;

// A declared width or height: a positive number, or a string of one ("400"); else null.
function declared(v) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Each image or figure under `blocks` with a src and a declared width: { path, block, src, width, height }, height null when unset. */
export function sizedImages(blocks) {
  const out = [];
  eachBlock(blocks, (b, path) => {
    const src = srcOf(b);
    const width = declared(b.width);
    if (src !== null && width !== null) out.push({ path, block: b, src, width, height: declared(b.height) });
  });
  return out;
}

/** How far image `r`'s declared ratio is off its file's (`real`), as a fraction; 0 when it declares no height. */
const offBy = (r, real) => (r.height === null ? 0 : Math.abs(r.width / r.height / (real.width / real.height) - 1));

/** The height that keeps image `r`'s declared width at its file's ratio, or null when its ratio is within 2 percent. */
export const fixedHeight = (r, real) => (offBy(r, real) > RATIO_SLACK ? Math.max(1, Math.round((r.width * real.height) / real.width)) : null);

/** image-size's problems in `blocks`, { rule, path, message }: a ratio more than 2 percent off the file's, or a width over twice the file's. */
export function imageSizeProblems(blocks, sizeOf) {
  const out = [];
  for (const r of sizedImages(blocks)) {
    const real = sizeOf(r.src);
    if (!real) continue;
    const sizes = `declared ${r.width}x${r.height ?? '?'}, the file is ${real.width}x${real.height}`;
    const height = fixedHeight(r, real);
    if (height !== null) out.push({ rule: 'image-ratio', path: r.path, message: `${sizes}: the ratio is ${Math.round(offBy(r, real) * 100)}% off, so the picture stretches; images --fix sets the height to ${height}` });
    if (r.width > MAX_UPSCALE * real.width) out.push({ rule: 'image-upscaled', path: r.path, message: `${sizes}: shown at more than twice its width, so it blurs; use a larger file or a smaller width` });
  }
  return out;
}
