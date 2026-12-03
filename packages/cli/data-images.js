// SPDX-License-Identifier: Apache-2.0
// The import's data: images (a pasted screenshot, Google Docs' Markdown export) written out as
// files beside the doc, so the doc stays small enough for lint, diff and the readers' caps.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { eachBlock } from './block-walk.js';
import { imageSize } from './image-size.js';
import { writeWords } from './shared.js';

// The largest picture written out, decoded; a bigger one stays in the doc as written.
export const MAX_DATA_IMAGE = 10 * 1024 * 1024;
const DATA = /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,([A-Za-z0-9+/]*={0,2})$/i;
const EXT = { png: 'png', jpeg: 'jpg', gif: 'gif', webp: 'webp', 'svg+xml': 'svg' };

const isData = (src) => typeof src === 'string' && /^data:/i.test(src);

/** The picture in a data: address as { ext, data, size }, or { why } when it stays as written. */
function decode(src, allowSvg, max) {
  const m = DATA.exec(src);
  if (!m) return { why: 'not a base64 png, jpeg, gif, webp or svg: left in the doc as written' };
  const type = m[1].toLowerCase();
  if (type === 'svg+xml' && !allowSvg) return { why: 'an svg can carry script: left in the doc; --allow-svg writes it as a file' };
  if (Math.floor((m[2].length * 3) / 4) > max) return { why: `over ${max / 1024 / 1024} MB: left in the doc as written` };
  const data = Buffer.from(m[2], 'base64');
  const size = type === 'svg+xml' ? null : imageSize(data);
  const whole = data.toString('base64').replace(/=+$/, '') === m[2].replace(/=+$/, '');
  if (!whole || data.length === 0 || (type !== 'svg+xml' && !size)) return { why: `does not decode as ${type === 'svg+xml' ? 'svg' : 'a png, jpeg, gif or webp'}: left in the doc as written` };
  return { ext: size ? EXT[size.type] : EXT[type], data, size };
}

/**
 * The picture in the data: address `src` as { name, data, size }, name <stem>-images/<hash>.<ext>,
 * named by its bytes so the same picture is one file; { why } when it stays as written.
 */
export function dataImageFile(src, stem, { allowSvg = false, max = MAX_DATA_IMAGE } = {}) {
  const got = decode(src, allowSvg, max);
  if (got.why) return got;
  return { name: `${stem}-images/${crypto.createHash('sha256').update(got.data).digest('hex').slice(0, 12)}.${got.ext}`, data: got.data, size: got.size };
}

/**
 * Each image block of `doc` whose src is a data: address. With `stem` (the -o doc's name without
 * its extension), each that decodes gets src ./<stem>-images/<hash>.<ext>, its width and height when
 * not set, and an entry { name, data } in the list returned, once per picture; one that does not, an
 * svg without `allowSvg`, or one over MAX_DATA_IMAGE stays as written with a data_image_kept notice.
 * Without `stem` (no -o) or with `keep` they all stay, with one data_images_inline notice of their bytes.
 */
export function dataImages(doc, notices, { stem, allowSvg = false, keep = false } = {}) {
  const found = [];
  eachBlock(doc?.blocks, (b, at) => {
    if (b.type === 'image' && isData(b.src)) found.push([b, at]);
  });
  const files = new Map();
  if (stem === undefined || keep) {
    if (found.length) {
      const bytes = found.reduce((n, [b]) => n + Buffer.byteLength(b.src), 0);
      const fix = keep ? 'left in the doc as --keep-data-images asks' : 'import with -o to write them as files beside the doc';
      notices.push({ code: 'data_images_inline', path: found[0][1], images: found.length, bytes, fix: `${found.length} data: image${found.length === 1 ? '' : 's'}, ${bytes} bytes, ${fix}` });
    }
    return [];
  }
  for (const [b, at] of found) {
    const got = dataImageFile(b.src, stem, { allowSvg });
    if (got.why) {
      notices.push({ code: 'data_image_kept', path: at, fix: got.why });
      continue;
    }
    // Named by its bytes, so a second import, or the same picture twice, writes one file.
    files.set(got.name, got.data);
    b.src = `./${got.name}`;
    if (got.size && b.width === undefined && b.height === undefined) Object.assign(b, { width: got.size.width, height: got.size.height });
  }
  return [...files].map(([name, data]) => ({ name, data }));
}

/** Write `files` from dataImages under `folder`, each one not there already; a failure as { kind: 'write', message }. */
export function writeDataImages(files = [], folder) {
  for (const { name, data } of files) {
    const file = path.join(folder, name);
    try {
      if (fs.existsSync(file) && fs.statSync(file).size === data.length) continue;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, data);
    } catch (error) {
      return { kind: 'write', message: `cannot write ${name}: ${writeWords(error)}` };
    }
  }
}
