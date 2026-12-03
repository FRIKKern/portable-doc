// The playground's image drop and paste: an image file becomes an image block after the block the
// caret is in, its src a data:image address and its size read by the command line's size reader;
// an SVG and a file over 2 MB are refused. The code bundles for the browser with no node: import.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { validate } from '@portable-doc/validate';
import { imageBlockOf, imageDrop, isImageFile, MAX_IMAGE_BYTES } from './playground/image-drop.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
// A 1 by 1 PNG.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const png = (name = 'dot.png') => new File([Buffer.from(PNG, 'base64')], name, { type: 'image/png' });
const DOC = `${JSON.stringify(
  {
    blocks: [
      { type: 'paragraph', id: 'first', content: [{ type: 'text', value: 'One.' }] },
      { type: 'paragraph', id: 'second', content: [{ type: 'text', value: 'Two.' }] },
    ],
  },
  null,
  2,
)}\n`;

test('a 1x1 PNG becomes an image block with a data:image/png src, width 1 and height 1, after the selected block', async () => {
  const caret = DOC.indexOf('One.');
  const added = await imageDrop(DOC, caret, png());
  assert.equal(added.at, '/blocks/1');
  const doc = JSON.parse(added.text);
  assert.deepEqual(doc.blocks.map((b) => b.id), ['first', 'image-1', 'second']);
  assert.deepEqual(doc.blocks[1], { type: 'image', id: 'image-1', src: `data:image/png;base64,${PNG}`, alt: '', width: 1, height: 1 });
  assert.ok(added.text.endsWith('}\n') && added.text.includes('\n  "blocks": ['), 'laid out as the editor had it');
  assert.match(added.status, /^Added dot\.png \(1 by 1\) at \/blocks\/1\. Write what it shows in its alt field\.$/);
  assert.deepEqual(validate(doc), { ok: true });
});

test('the image goes at the end with no caret, takes a free id, and fills an empty editor', async () => {
  const taken = JSON.stringify([{ type: 'divider', id: 'image-1' }]);
  const end = await imageDrop(taken, null, png());
  assert.deepEqual(JSON.parse(end.text).map((b) => b.id), ['image-1', 'image-2']);
  assert.equal(end.at, '/1');
  const fresh = await imageDrop('  ', 0, png());
  assert.equal(fresh.at, '/blocks/0');
  assert.equal(JSON.parse(fresh.text).blocks[0].src.slice(0, 22), 'data:image/png;base64,');
  assert.match((await imageDrop('{"blocks": [', 3, png())).error, /does not parse/);
});

test('an SVG file is refused, by type or by name', async () => {
  const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], 'logo.svg', { type: 'image/svg+xml' });
  assert.equal((await imageBlockOf(svg)).error, "logo.svg is an SVG, which can carry script; link the file in an image's src instead");
  assert.match((await imageDrop(DOC, 0, new File(['<svg/>'], 'logo.svg'))).error, /SVG, which can carry script/);
});

test('a 3 MB file is refused unread, saying to link the file instead', async () => {
  const big = { name: 'photo.jpg', type: 'image/jpeg', size: 3 * 1024 * 1024, arrayBuffer: () => assert.fail('a file over the limit is not read') };
  assert.equal(MAX_IMAGE_BYTES, 2 * 1024 * 1024);
  assert.equal((await imageBlockOf(big)).error, "photo.jpg is over 2 MB; link the file in an image's src instead of adding it to the doc");
  const real = new File([new Uint8Array(3 * 1024 * 1024)], 'huge.png', { type: 'image/png' });
  assert.match((await imageDrop(DOC, 0, real)).error, /^huge\.png is over 2 MB; link the file/);
});

test('a file whose header is no PNG, JPEG, GIF or WebP is refused; other files are not images', async () => {
  assert.equal((await imageBlockOf(new File(['BM....'], 'old.bmp', { type: 'image/bmp' }))).error, 'old.bmp is not a PNG, JPEG, GIF or WebP whose size can be read');
  assert.equal(isImageFile(png()), true);
  assert.equal(isImageFile(new File(['x'], 'shot.WEBP')), true);
  assert.equal(isImageFile(new File(['{}'], 'doc.json', { type: 'application/json' })), false);
  assert.equal(isImageFile(new File(['# Hi'], 'notes.md')), false);
});

test('the image drop bundles for the browser with no node: import, the size reader included', () => {
  const { metafile, outputFiles } = buildSync({
    absWorkingDir: root,
    entryPoints: ['scripts/playground/image-drop.js'],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    metafile: true,
    write: false,
    logLevel: 'silent',
  });
  const inputs = Object.keys(metafile.inputs);
  assert.ok(inputs.includes('packages/cli/image-size.js'), 'the size reader is bundled, not copied');
  assert.deepEqual(inputs.filter((file) => file.startsWith('node:') || file === 'packages/cli/image-file.js'), []);
  assert.doesNotMatch(Buffer.from(outputFiles[0].contents).toString('utf8'), /\bfrom\s*["']node:/);
});
