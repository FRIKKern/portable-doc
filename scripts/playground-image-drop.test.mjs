// The playground's image way in: a png, jpeg, gif or webp file dropped on the editor or pasted goes in
// as an image block after the block the caret is in, its src a data:image address and its width and
// height read from its header; an SVG and a file over 2 MB are refused; the size reader bundles for
// the browser with no Node built-in.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { imageSize as cliImageSize } from '../packages/cli/image-size.js';
import { bundlePlayground } from './playground/build.mjs';
import { base64, droppedImage, imageBlockOf, isImageFile, MAX_IMAGE_BYTES, readImageFile } from './playground/image-drop.js';

// A whole 1x1 PNG: signature, IHDR, one IDAT and IEND.
const PNG_1X1 = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
// The 10 header bytes a GIF's screen size sits in: 3 wide, 2 high.
const GIF_3X2 = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 3, 0, 2, 0, 0, 0, 0]);
const file = (name, type, bytes) => ({ name, type, size: bytes.length, bytes });
const DOC = `{
  "blocks": [
    { "type": "heading", "id": "intro", "level": 1, "content": [{ "type": "text", "value": "Harbour" }] },
    { "type": "paragraph", "id": "image-1", "content": [{ "type": "text", "value": "Boats." }] }
  ]
}
`;

test('a 1x1 PNG becomes an image block with a data:image/png src, width 1 and height 1, after the selected block', () => {
  const caret = DOC.indexOf('"heading"');
  const added = droppedImage(file('dot.png', 'image/png', PNG_1X1), DOC, caret);
  assert.equal(added.error, undefined);
  assert.equal(added.at, '/blocks/1');
  const { blocks } = JSON.parse(added.text);
  assert.deepEqual(blocks.map((b) => b.id), ['intro', 'image-2', 'image-1'], 'after the heading the caret is in, with an id not in the doc');
  const image = blocks[1];
  assert.equal(image.type, 'image');
  assert.equal(image.src, `data:image/png;base64,${Buffer.from(PNG_1X1).toString('base64')}`);
  assert.equal(image.width, 1);
  assert.equal(image.height, 1);
  assert.equal(image.alt, undefined, 'no alt: the Fields pane asks for it and lint image-alt names it');
  assert.match(added.status, /^Added dot\.png as an image block at \/blocks\/1, 1 by 1\. Say what it shows in alt\.$/);
  assert.ok(added.text.endsWith('\n'), 'the text keeps its last newline');
});

test('an image dropped on an empty editor makes a doc of it; the type is the header’s, not the name’s', () => {
  const added = droppedImage(file('wide.png', 'image/png', GIF_3X2), '', null);
  assert.equal(added.at, '/blocks/0');
  const [image] = JSON.parse(added.text).blocks;
  assert.deepEqual({ id: image.id, width: image.width, height: image.height }, { id: 'image-1', width: 3, height: 2 });
  assert.match(image.src, /^data:image\/gif;base64,/);
});

test('an SVG and a 3 MB file are refused with their messages, the big one before its bytes are read', async () => {
  const svg = file('logo.svg', 'image/svg+xml', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));
  assert.equal(droppedImage(svg, DOC, 0).error, 'logo.svg: an SVG can carry script, so the playground does not take it in; link it from a file instead');
  const big = { name: 'photo.jpg', type: 'image/jpeg', size: 3_000_000, arrayBuffer: () => Promise.reject(new Error('not read')) };
  assert.ok(big.size > MAX_IMAGE_BYTES);
  assert.deepEqual(await readImageFile(big), { error: 'photo.jpg: over 2 MB, too big to hold in the doc; link it as a file instead' });
  assert.deepEqual(imageBlockOf(file('photo.jpg', 'image/jpeg', new Uint8Array(3_000_000))), { error: 'photo.jpg: over 2 MB, too big to hold in the doc; link it as a file instead' });
  assert.match(imageBlockOf(file('notes.png', 'image/png', new TextEncoder().encode('not an image'))).error, /^notes\.png: not a png, jpeg, gif or webp/);
  assert.match(droppedImage(file('dot.png', 'image/png', PNG_1X1), '{ "blocks": [', 0).error, /does not parse/);
});

test('image files are told from docs by media type or ending; base64 and the header reader match Node’s', () => {
  for (const f of [{ name: 'a.PNG' }, { name: 'b.jpeg' }, { name: 'c.webp' }, { name: 'clip', type: 'image/png' }]) assert.ok(isImageFile(f), f.name);
  for (const f of [{ name: 'doc.json', type: 'application/json' }, { name: 'notes.md' }]) assert.ok(!isImageFile(f), f.name);
  for (const n of [0, 1, 2, 3, 4, 5, 300]) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37) & 255);
    assert.equal(base64(bytes), Buffer.from(bytes).toString('base64'), `${n} bytes`);
  }
  assert.deepEqual(cliImageSize(Buffer.from(PNG_1X1)), { type: 'png', width: 1, height: 1 }, 'the CLI reads the same header through image-header.js');
});

test('the size reader the playground bundles imports no Node built-in, and the bundle builds', () => {
  for (const f of ['../packages/cli/image-header.js', './playground/image-drop.js']) {
    const source = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /from\s+['"]node:|\bBuffer\b|\bprocess\./, f);
  }
  // A browser build cannot resolve a node: import, so the bundle building at all is the proof.
  const bundle = bundlePlayground().toString('utf8');
  assert.ok(bundle.includes('an SVG can carry script'), 'the image way in is in the bundle');
});
