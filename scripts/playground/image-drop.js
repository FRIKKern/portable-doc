// An image file dropped on the playground's editor or pasted from the clipboard, as an image block
// after the block the caret is in: its src a data:image address, its width and height read from the
// file's header by the command line's size reader (packages/cli/image-size.js), and an empty alt for
// the writer to fill. Plain functions, so the tests run them without a browser.
import { HEAD, imageSize } from '../../packages/cli/image-size.js';
import { afterCaret, openDoc } from './paste-html.js';
import { MAX_DOC_BYTES, overCap } from './share.js';

/** The largest image file taken in: a bigger one makes the doc too heavy to edit, share or lint. */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const PICTURE = /\.(png|jpe?g|gif|webp|svg)$/i;
const isSvg = (file) => /svg/i.test(file.type ?? '') || /\.svg$/i.test(file.name ?? '');

/** Whether `file` (a File, or anything with name and type) is a picture, so a drop or paste goes in as an image block, not as a doc. */
export const isImageFile = (file) => Boolean(file) && (/^image\//i.test(file.type ?? '') || PICTURE.test(file.name ?? ''));

/** Why `file` is not taken in before its bytes are read (an SVG, or over MAX_IMAGE_BYTES), or null. */
export function imageRefusal(file, max = MAX_IMAGE_BYTES) {
  const name = file.name || 'The image';
  if (isSvg(file)) return `${name} is an SVG, which can carry script: link the file instead, with its address in an image block's src`;
  if (overCap(file.size ?? 0, max)) return `${name} is over ${max / 1024 / 1024} MB: link the file instead, with its address in an image block's src`;
  return null;
}

// Bytes as base64, one byte at a time: no spread into a call, which a large file would overflow.
function base64Of(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const freshId = (taken) => {
  let n = 1;
  while (taken.has(`image-${n}`)) n += 1;
  return `image-${n}`;
};

/**
 * The image block for the file `file` whose bytes are `bytes` (a Uint8Array): { block }, its id
 * image-N not in `taken`, or { error } for an SVG, a file over `max` or bytes that are not a png,
 * jpeg, gif or webp. The type is the header's, not the name's; the size reader sees the header bytes only.
 */
export function imageBlockOf(file, bytes, taken = new Set(), max = MAX_IMAGE_BYTES) {
  const refused = imageRefusal({ name: file.name, type: file.type, size: bytes.length }, max);
  if (refused) return { error: refused };
  const size = imageSize(bytes.subarray(0, HEAD));
  if (!size) return { error: `${file.name || 'The image'} is not a png, jpeg, gif or webp the playground can read` };
  return { block: { type: 'image', id: freshId(taken), src: `data:image/${size.type};base64,${base64Of(bytes)}`, alt: '', width: size.width, height: size.height } };
}

/**
 * What adding the image `file` (its bytes `bytes`) does to the editor's text `current`, the caret at
 * offset `caret` (null: at the end): { text, at, status } with the image block after the top block
 * the caret is in, `at` its path, or { error }. An empty editor becomes a doc of the one image.
 */
export function droppedImage(file, bytes, current, caret = null, limit = MAX_DOC_BYTES) {
  const empty = String(current ?? '').trim() === '';
  const open = empty ? { taken: new Set() } : openDoc(current);
  if (!open) return { error: 'the editor holds no doc with a blocks list to add it to; fix its JSON first' };
  const made = imageBlockOf(file, bytes, open.taken);
  if (made.error) return { error: made.error };
  const { text, at } = empty ? { text: `${JSON.stringify({ blocks: [made.block] }, null, 2)}\n`, at: '/blocks/0' } : afterCaret(current, caret, open, [made.block]);
  if (overCap(text, limit)) return { error: `the image makes the doc too big for the editor (over ${limit / 1_000_000} MB): link the file instead` };
  const { width, height } = made.block;
  return { text, at, status: `Added a ${width}×${height} image at ${at}. Write its alt text in the Fields pane: say what it shows.` };
}

/** The first image among a drop's or a paste's files, or undefined. */
export const imageFileIn = (files) => [...(files ?? [])].find(isImageFile);
