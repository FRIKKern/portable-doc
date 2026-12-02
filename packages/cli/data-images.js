// SPDX-License-Identifier: Apache-2.0
// `import -o`: each image block whose src is a data:image URL (a pasted screenshot, or Google Docs'
// Markdown export, which writes every image so) written out as a file beside the doc, so the doc
// stays small enough to lint, diff and read. The file is named by a short hash of its bytes, so a
// second import writes nothing new.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { imageSize } from './image-size.js';
import { writeWords } from './shared.js';

/** The most bytes one data: image may decode to and still be written out; a bigger one stays as written. */
export const DATA_IMAGE_CAP = 10 * 1024 * 1024;
const DATA = /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,(.*)$/is;
const EXT = { png: 'png', jpeg: 'jpg', gif: 'gif', webp: 'webp', 'svg+xml': 'svg' };
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

// Every image block under `value` whose src is a data: URL, with its JSON pointer.
function dataImages(value, at, found) {
  if (Array.isArray(value)) value.forEach((v, i) => dataImages(v, `${at}/${i}`, found));
  else if (value !== null && typeof value === 'object') {
    if (value.type === 'image' && typeof value.src === 'string' && /^data:/i.test(value.src)) found.push({ block: value, path: at });
    for (const [key, v] of Object.entries(value)) if (v !== null && typeof v === 'object') dataImages(v, `${at}/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`, found);
  }
  return found;
}

// A data: image's bytes and type as { type, data, size }, or { why } when it is not written out.
function decode(src, allowSvg) {
  const m = DATA.exec(src);
  if (!m) return { why: 'the data: image is not a base64 png, jpeg, gif, webp or svg' };
  const type = m[1].toLowerCase();
  if (type === 'svg+xml' && !allowSvg) return { why: 'an svg data: image can carry script; pass --allow-svg to write it out' };
  const b64 = m[2].replace(/\s+/g, '');
  if (b64.length === 0 || b64.length % 4 !== 0 || !BASE64.test(b64)) return { why: 'the data: image does not decode as base64' };
  if ((b64.length / 4) * 3 > DATA_IMAGE_CAP + 2) return { why: `the data: image is over ${DATA_IMAGE_CAP} bytes` };
  const data = Buffer.from(b64, 'base64');
  if (type === 'svg+xml') return { type, data, size: null };
  const size = imageSize(data);
  if (size?.type !== type) return { why: `the data: image does not decode as a ${type} image` };
  return { type, data, size };
}

/**
 * The data:image URLs in `doc`'s image blocks, nested ones too. Given `name` (the doc file's name
 * without its extension) and not `keep`, each png, jpeg, gif or webp that decodes and is under
 * DATA_IMAGE_CAP (an svg only with `allowSvg`) gets src ./<name>-images/<hash>.<ext> and, unless the
 * block has them, its width and height; any other stays as written with one data_image_kept notice.
 * Without `name`, or with `keep`, every one stays, with one data_images_inline notice of their count
 * and bytes. Returns { doc, images, notices }: `doc` a changed copy (else `doc` itself) and `images`
 * each file to write, { name: '<name>-images/<hash>.<ext>', data }, once.
 */
export function outlineDataImages(doc, { name, keep = false, allowSvg = false } = {}) {
  const found = dataImages(doc?.blocks, '/blocks', []);
  if (!found.length) return { doc, images: [], notices: [] };
  if (name === undefined || keep) {
    const bytes = found.reduce((sum, f) => sum + Buffer.byteLength(f.block.src), 0);
    const why = keep ? 'kept in the doc by --keep-data-images' : 'kept in the doc; import with -o to write each as a file beside it';
    return { doc, images: [], notices: [{ code: 'data_images_inline', path: found[0].path, count: found.length, bytes, fix: `${found.length} data: image${found.length === 1 ? '' : 's'}, ${bytes} bytes, ${why}` }] };
  }
  const copy = structuredClone(doc);
  const images = new Map();
  const notices = [];
  for (const { block, path: at } of dataImages(copy.blocks, '/blocks', [])) {
    const read = decode(block.src, allowSvg);
    if (read.why) {
      notices.push({ code: 'data_image_kept', path: at, fix: read.why });
      continue;
    }
    const file = `${name}-images/${crypto.createHash('sha256').update(read.data).digest('hex').slice(0, 12)}.${EXT[read.type]}`;
    if (!images.has(file)) images.set(file, read.data);
    block.src = `./${encodeURIComponent(name)}-images/${path.posix.basename(file)}`;
    if (read.size && block.width === undefined && block.height === undefined) Object.assign(block, { width: read.size.width, height: read.size.height });
  }
  return { doc: copy, images: [...images].map(([file, data]) => ({ name: file, data })), notices };
}

/** Write each { name, data } of `images` under `folder`, making its folder; a file already there (named by its bytes' hash) is left. A failure as { kind: 'write', message }. */
export function writeDataImages(images = [], folder) {
  for (const { name, data } of images) {
    const file = path.join(folder, name);
    try {
      if (fs.existsSync(file)) continue;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, data);
    } catch (error) {
      return { kind: 'write', message: `cannot write ${name}: ${writeWords(error)}` };
    }
  }
}
