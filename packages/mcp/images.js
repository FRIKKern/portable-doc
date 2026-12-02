// The images tool: each image, figure and field-image in a doc, as portable-doc images --json lists it,
// with the problems a reader would meet named, so an agent fixes each with one apply_ops edit at its path.

import { images as listImages } from '../cli/commands/images.js';
import { isFileName } from '../cli/lint-core.js';

/** Alt text longer than this is read out as a paragraph, not a name for the image. */
export const MAX_ALT = 150;

/** What images can name, in the order they are checked. */
export const PROBLEMS = ['no-alt', 'alt-file-name', 'alt-too-long', 'no-size', 'unsafe-src'];

// A src a page can load without risk: http, https, a relative or /path, or an inline data:image.
const isSafe = (src) => {
  const s = src.trim();
  if (s === '' || s.startsWith('#') || s.startsWith('//')) return false;
  if (/^https?:\/\/./i.test(s) || /^data:image\//i.test(s)) return true;
  return !/^[a-z][a-z0-9+.-]*:/i.test(s);
};

/** The problems of one listed image. A field-image holds no width or height, so it is never no-size. */
export function problems({ type, src, alt, width, height }) {
  const out = [];
  const a = alt.trim();
  if (a === '') out.push('no-alt');
  else if (isFileName(a)) out.push('alt-file-name');
  if (a.length > MAX_ALT) out.push('alt-too-long');
  if (type !== 'field-image' && (width === null || height === null)) out.push('no-size');
  if (!isSafe(src)) out.push('unsafe-src');
  return out;
}

/** { images: [{ path, type, src, alt, width, height, problems }] } for the blocks of `doc`, nested ones too, in document order. */
export function imagesReply(doc) {
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  return { images: listImages(blocks).map(({ block, ...r }) => ({ ...r, problems: problems(r) })) };
}
