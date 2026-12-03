// The playground's image way in: a png, jpeg, gif or webp dropped on the editor or pasted goes in as
// an image block after the block the caret is in, its size read from the header; an SVG and a file
// over 2 MB are refused. The logic bundles for the browser with no node: import.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { validate } from '@portable-doc/validate';
import { droppedImage, imageBlockOf, imageFileIn, imageRefusal, isImageFile, MAX_IMAGE_BYTES } from './playground/image-drop.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

// A whole 1x1 PNG: signature, IHDR, one IDAT row and IEND.
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PNG = Uint8Array.from(atob(PNG_BASE64), (c) => c.charCodeAt(0));
// A GIF's header: its screen is 3 wide, 2 high.
const GIF = Uint8Array.from([...'GIF89a'].map((c) => c.charCodeAt(0)).concat([3, 0, 2, 0, 0, 0, 0]));
const png = { name: 'dot.png', type: 'image/png', size: PNG.length };

const doc = { blocks: [{ type: 'heading', id: 'top', level: 1, text: 'Top' }, { type: 'paragraph', id: 'p', text: 'Second' }] };
const text = `${JSON.stringify(doc, null, 2)}\n`;

test('a 1x1 PNG becomes an image block with a data:image/png src, width 1 and height 1, after the selected block', () => {
  const added = droppedImage(png, PNG, text, text.indexOf('"Top"'));
  assert.equal(added.at, '/blocks/1');
  assert.equal(added.status, 'Added a 1×1 image at /blocks/1. Write its alt text in the Fields pane: say what it shows.');
  assert.ok(added.text.endsWith('}\n'), 'laid out as the text was');
  const after = JSON.parse(added.text);
  assert.deepEqual(after.blocks.map((b) => b.type), ['heading', 'image', 'paragraph']);
  const image = after.blocks[1];
  assert.equal(image.src, `data:image/png;base64,${PNG_BASE64}`);
  assert.equal(image.width, 1);
  assert.equal(image.height, 1);
  assert.equal(image.alt, '', 'an empty alt, for the writer to fill');
  assert.equal(image.id, 'image-1');
  assert.deepEqual(validate(after), { ok: true });
  assert.equal(JSON.parse(droppedImage(png, PNG, text, 0).text).blocks[0].type, 'image', 'a caret before every block puts it first');
  assert.equal(JSON.parse(droppedImage(png, PNG, text, null).text).blocks.at(-1).type, 'image', 'no caret: at the end');
});

test('the type and size come from the header, ids stay unique, and an empty editor becomes a doc of the image', () => {
  const taken = new Set(['image-1']);
  const { block } = imageBlockOf({ name: 'screen.png', type: 'image/png' }, GIF, taken);
  assert.match(block.src, /^data:image\/gif;base64,/, 'the header says gif, whatever the name says');
  assert.deepEqual([block.width, block.height, block.id], [3, 2, 'image-2']);
  const fresh = droppedImage(png, PNG, '  \n', 0);
  assert.equal(fresh.at, '/blocks/0');
  assert.deepEqual(JSON.parse(fresh.text).blocks.map((b) => b.type), ['image']);
  assert.match(imageBlockOf(png, Uint8Array.from([1, 2, 3])).error, /not a png, jpeg, gif or webp/);
  assert.match(droppedImage(png, PNG, '{"blocks": [').error, /no doc with a blocks list/);
});

test('an SVG file and a 3 MB file are refused with their messages', () => {
  const svg = { name: 'logo.svg', type: 'image/svg+xml', size: 200 };
  assert.equal(imageRefusal(svg), "logo.svg is an SVG, which can carry script: link the file instead, with its address in an image block's src");
  assert.match(droppedImage(svg, PNG, text, null).error, /SVG, which can carry script/, 'refused even when its bytes would read');
  const big = { name: 'photo.jpg', type: 'image/jpeg', size: 3 * 1024 * 1024 };
  assert.equal(imageRefusal(big), "photo.jpg is over 2 MB: link the file instead, with its address in an image block's src");
  const bytes = new Uint8Array(3 * 1024 * 1024);
  bytes.set(PNG);
  assert.match(droppedImage(big, bytes, text, null).error, /over 2 MB: link the file instead/);
  assert.equal(MAX_IMAGE_BYTES, 2 * 1024 * 1024);
  assert.equal(imageRefusal(png), null);
});

test('a drop or paste with an image file goes the image way; other files open as docs, as before', () => {
  assert.equal(isImageFile({ name: 'notes.md', type: 'text/markdown' }), false);
  assert.equal(isImageFile({ name: 'shot', type: 'image/webp' }), true, 'a pasted screenshot has a type, maybe no ending');
  assert.equal(isImageFile({ name: 'a.JPEG', type: '' }), true);
  assert.equal(imageFileIn([{ name: 'doc.json', type: 'application/json' }]), undefined);
  assert.equal(imageFileIn([{ name: 'doc.json', type: 'application/json' }, png]), png);
  assert.equal(imageFileIn(undefined), undefined);
});

test('the image logic, the size reader with it, bundles for the browser with no node: import', () => {
  const result = buildSync({ absWorkingDir: root, entryPoints: ['scripts/playground/image-drop.js'], bundle: true, format: 'esm', platform: 'browser', write: false, logLevel: 'silent' });
  const out = Buffer.from(result.outputFiles[0].contents).toString('utf8');
  assert.match(out, /IHDR/, 'the size reader is in the bundle');
  assert.doesNotMatch(out, /\bfrom\s*["']node:|require\(["']node:/);
});
