// An image file dropped on the editor or pasted from the clipboard as an image block: its src a
// data:image address, its width and height read from the file's header by the CLI's size reader
// (packages/cli/image-header.js), put after the block the caret is in, or as a new doc in an empty
// editor. No alt: the Fields pane asks for it, and lint's image-alt names it until it is filled.
// Plain functions, so the tests run them without a browser.
import { HEAD, imageSize } from '../../packages/cli/image-header.js';
import { placeBlocks } from './paste-html.js';
import { MAX_DOC_BYTES } from './share.js';

/** The largest image file taken in; a bigger one is better linked as a file than held in the doc. */
export const MAX_IMAGE_BYTES = 2_000_000;

const SVG = /\.svg$/i;
const IMAGE = /\.(?:png|jpe?g|gif|webp|svg)$/i;

/** Whether `file` ({ name, type }) is an image, by its media type or its name's ending: it goes in as an image block, not opened as a doc. */
export const isImageFile = (file) => /^image\//i.test(String(file?.type ?? '')) || IMAGE.test(String(file?.name ?? ''));

/** Why `file` ({ name, type, size }) is refused before its bytes are read, or null. */
export function imageRefused(file) {
  const name = String(file?.name || 'the image');
  if (/svg/i.test(String(file?.type ?? '')) || SVG.test(name)) return `${name}: an SVG can carry script, so the playground does not take it in; link it from a file instead`;
  if (file.size > MAX_IMAGE_BYTES) return `${name}: over ${MAX_IMAGE_BYTES / 1_000_000} MB, too big to hold in the doc; link it as a file instead`;
  return null;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** The bytes `bytes` (a Uint8Array) in base64, with no Node built-in or btoa. */
export function base64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
  }
  return out;
}

/**
 * The image block of `file` ({ name, type, size, bytes }, `bytes` a Uint8Array): { block } with
 * the first id image-1, image-2, … not in `taken` (which gains it), or { error } for an SVG, a file
 * over MAX_IMAGE_BYTES, or a header that is not a png, jpeg, gif or webp. The type is the header's,
 * not the name's; the size reader reads the first HEAD bytes alone.
 */
export function imageBlockOf(file, taken = new Set()) {
  const refused = imageRefused({ ...file, size: file.size ?? file.bytes.length });
  if (refused) return { error: refused };
  const size = imageSize(file.bytes.subarray(0, HEAD));
  if (!size) return { error: `${file.name || 'the image'}: not a png, jpeg, gif or webp the playground can read the size of` };
  let n = 1;
  while (taken.has(`image-${n}`)) n += 1;
  taken.add(`image-${n}`);
  return { block: { type: 'image', id: `image-${n}`, src: `data:image/${size.type};base64,${base64(file.bytes)}`, width: size.width, height: size.height } };
}

/**
 * What dropping or pasting the image `file` does to the editor's text `current`, the caret at
 * `caret` (null: at the end): { text, at, status } with its block after the top block the caret is in
 * (`at` its path), a new doc of it when the editor is empty, or { error }.
 */
export function droppedImage(file, current, caret = null, limit = MAX_DOC_BYTES) {
  const empty = String(current ?? '').trim() === '';
  let made = null;
  const make = (taken) => {
    made = imageBlockOf(file, taken);
    return made.block ? [made.block] : [];
  };
  const placed = placeBlocks(empty ? '{"blocks": []}' : current, empty ? null : caret, make, limit);
  if (made?.error) return { error: made.error };
  if (!placed) return { error: 'the JSON in the editor does not parse to a doc with a blocks list, so there is nowhere to put the image' };
  if (placed.tooBig) return { error: `${file.name || 'the image'} makes the doc too big for the editor (over ${limit / 1_000_000} MB); link it as a file instead` };
  const text = empty ? `${JSON.stringify(JSON.parse(placed.text), null, 2)}\n` : placed.text;
  const { width, height } = made.block;
  return { text, at: placed.at, status: `Added ${file.name || 'the image'} as an image block at ${placed.at}, ${width} by ${height}. Say what it shows in alt.` };
}

/** The file's { name, type, size, bytes }, its bytes read only when it is not refused first: { error } then. */
export async function readImageFile(file) {
  const refused = imageRefused(file);
  if (refused) return { error: refused };
  return { name: file.name, type: file.type, size: file.size, bytes: new Uint8Array(await file.arrayBuffer()) };
}
