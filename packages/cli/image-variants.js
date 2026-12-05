// SPDX-License-Identifier: Apache-2.0
// Responsive variants of a local image, by the two common names: shot@2x.png and shot@3x.png for screen density,
// chart-400w.png for a width in pixels. render --standalone writes them as the image's srcset; images --unused and
// bundle count them as references of the image. Only files beside the image are read, never a web address.

import fs from 'node:fs';
import path from 'node:path';

// base, then @2x/@3x or -<N>w, then the same ending as the image.
const VARIANT = /^(.+?)(?:@([23])x|-([1-9]\d{0,4})w)(\.[a-z0-9]+)$/i;

/** The image a variant file name stands for ('shot@2x.png' gives 'shot.png'), or null for any other name. */
export function variantOf(name) {
  const m = VARIANT.exec(name);
  return m ? `${m[1]}${m[4]}` : null;
}

/** The variants of the image named `own` among the file names `names`, as variantFiles gives them: [{ name, x }] and [{ name, w }] sorted by size. */
export function variantsAmong(own, names) {
  const found = { density: [], widths: [] };
  for (const name of names) {
    const m = VARIANT.exec(name);
    if (!m || `${m[1]}${m[4]}` !== own) continue;
    if (m[2]) found.density.push({ name, x: Number(m[2]) });
    else found.widths.push({ name, w: Number(m[3]) });
  }
  found.density.sort((a, b) => a.x - b.x);
  found.widths.sort((a, b) => a.w - b.w);
  return found;
}

/** The variants beside the image file `file`, as [{ name, x }] and [{ name, w }] sorted by size; none when its folder cannot be read. */
export function variantFiles(file) {
  let names;
  try {
    names = fs.readdirSync(path.dirname(file), { withFileTypes: true });
  } catch {
    return { density: [], widths: [] };
  }
  return variantsAmong(path.basename(file), names.filter((e) => e.isFile() || e.isSymbolicLink()).map((e) => e.name));
}
