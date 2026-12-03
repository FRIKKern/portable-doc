// An image file dropped on the editor or pasted from the clipboard, as an image block put after the
// block the caret is in: src a data:image address, width and height read from the file's header by
// the command line's size reader, alt left empty for the writer to fill. Plain functions, so the
// tests run them without a browser.
import { eachBlock } from '../../packages/cli/block-walk.js';
import { IMAGE_HEAD_BYTES, imageSize } from '../../packages/cli/image-size.js';
import { parseJson } from './parse.js';
import { placeAfterCaret } from './paste-html.js';
import { MAX_DOC_BYTES, overCap } from './share.js';

/** The largest image file added to the doc; a bigger one is better linked than carried in the JSON. */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MIME = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

/** True when `file` (a File) looks like an image by its type or name, so a drop or paste is one. */
export const isImageFile = (file) => Boolean(file) && (/^image\//i.test(file.type ?? '') || /\.(png|jpe?g|gif|webp|svg)$/i.test(file.name ?? ''));

// One character a byte, then btoa; no spread into a call, which a big image would overflow.
function base64(bytes) {
  let s = '';
  for (const byte of bytes) s += String.fromCharCode(byte);
  return btoa(s);
}

/**
 * The image block for `file` (a File, or anything with name, type, size and arrayBuffer()):
 * { block } with src, width, height and an empty alt, or { error } for the status line. An SVG
 * is refused (it can carry script), as is a file over MAX_IMAGE_BYTES, unread.
 */
export async function imageBlockOf(file) {
  const name = file.name || 'the image';
  if (/svg/i.test(file.type ?? '') || /\.svg$/i.test(file.name ?? '')) return { error: `${name} is an SVG, which can carry script; link the file in an image's src instead` };
  if (overCap(file.size, MAX_IMAGE_BYTES)) return { error: `${name} is over ${MAX_IMAGE_BYTES / 1024 / 1024} MB; link the file in an image's src instead of adding it to the doc` };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const size = imageSize(bytes.subarray(0, IMAGE_HEAD_BYTES));
  if (!size) return { error: `${name} is not a PNG, JPEG, GIF or WebP whose size can be read` };
  return { block: { type: 'image', src: `data:${MIME[size.type]};base64,${base64(bytes)}`, alt: '', width: size.width, height: size.height } };
}

/**
 * The editor's text `current` with the image in `file` added after the block the caret is in:
 * { text, at, status }, `at` the new block's pointer, or { error } for the status line.
 * An empty editor becomes a doc of the one image.
 */
export async function imageDrop(current, caret, file, limit = MAX_DOC_BYTES) {
  const made = await imageBlockOf(file);
  if (made.error) return made;
  const empty = String(current ?? '').trim() === '';
  const parsed = empty ? { ok: true, value: { blocks: [] } } : parseJson(current);
  const doc = parsed.ok ? parsed.value : null;
  const list = Array.isArray(doc) ? doc : doc && typeof doc === 'object' && Array.isArray(doc.blocks) ? doc.blocks : null;
  if (!list) return { error: parsed.ok ? 'the doc has no blocks list to add the image to' : 'the JSON does not parse, so the image has nowhere to go' };
  const taken = new Set();
  eachBlock(list, (b) => typeof b.id === 'string' && taken.add(b.id));
  let n = 1;
  while (taken.has(`image-${n}`)) n += 1;
  const block = { type: 'image', id: `image-${n}`, ...made.block };
  const { text, at } = placeAfterCaret(empty ? '{\n  "blocks": []\n}\n' : current, doc, [block], empty ? null : caret);
  if (overCap(text, limit)) return { error: `the image makes the doc too big for the editor (over ${limit / 1_000_000} MB); link the file in an image's src instead` };
  return { text, at, status: `Added ${file.name || 'the image'} (${block.width} by ${block.height}) at ${at}. Write what it shows in its alt field.` };
}
