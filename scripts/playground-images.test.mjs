// The playground's Images tab: imagesOf lists every image block in document order (in figures and
// cards too) with its alt, caption and size, flagged with lint's own image-alt, alt-filename and
// alt-long problems; an alt changed through the Fields pane's setField clears its flag; Flagged only
// keeps the flagged; and each entry's path selects its image block through rangeOfPointer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setField } from './playground/block-form.js';
import { flaggedOf, imagesOf, previewable } from './playground/images.js';
import { lintOf } from './playground/lint.js';
import { rangeOfPointer } from './playground/parse.js';

const THREE = {
  blocks: [
    { type: 'image', src: 'harbour.jpg' },
    { type: 'figure', caption: 'Figure 2: the quay at noon', child: { type: 'image', src: 'https://a.example/quay.png', alt: 'IMG_01.png' } },
    { type: 'card', slots: { media: [{ type: 'image', src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', alt: 'Boats tied up at the quay', width: 640, height: '480' }] } },
  ],
};
const at = (doc, pointer) => pointer.split('/').slice(1).reduce((v, key) => v[key], doc);

test('a doc with three images lists all three, two flagged by image-alt and alt-filename', () => {
  const images = imagesOf(THREE);
  assert.deepEqual(images.map((i) => i.path), ['/blocks/0', '/blocks/1/child', '/blocks/2/slots/media/0']);
  assert.deepEqual(images.map((i) => i.problems.map((p) => p.rule)), [['image-alt'], ['alt-filename'], []]);
  assert.deepEqual(images.map((i) => i.alt), ['', 'IMG_01.png', 'Boats tied up at the quay']);
  assert.equal(images[1].caption, 'Figure 2: the quay at noon', "a figure's caption is its image's");
  assert.deepEqual([images[2].width, images[2].height], ['640', '480']);
  assert.deepEqual([images[0].width, images[0].height], ['', '']);
  const lint = lintOf(THREE).list.filter((p) => p.path === '/blocks/0');
  assert.deepEqual(images[0].problems, lint.map(({ rule, message }) => ({ rule, message })), "the flags are lint's own problems");
});

test('alt-long flags an alt over 150 characters, and a rule left out by the settings flags nothing', () => {
  const doc = { blocks: [{ type: 'image', src: 'a.png', alt: 'x '.repeat(100) }] };
  assert.deepEqual(imagesOf(doc)[0].problems.map((p) => p.rule), ['alt-long']);
  assert.deepEqual(imagesOf(doc, { skip: new Set(['alt-long']) })[0].problems, []);
});

test("editing the first image's alt updates the doc and clears its flag", () => {
  const text = JSON.stringify(THREE, null, 2);
  const edited = setField(text, '/blocks/0', 'alt', 'The harbour at dawn');
  assert.equal(edited.error, undefined);
  const doc = JSON.parse(edited.text);
  assert.equal(doc.blocks[0].alt, 'The harbour at dawn');
  const images = imagesOf(doc);
  assert.deepEqual(images[0].problems, []);
  assert.deepEqual(flaggedOf(images).map((i) => i.path), ['/blocks/1/child']);
});

test('Flagged only keeps the two flagged images', () => {
  assert.deepEqual(flaggedOf(imagesOf(THREE)).map((i) => i.path), ['/blocks/0', '/blocks/1/child']);
});

test("a click's path selects the image block in the JSON; a bare array gives /N paths", () => {
  const text = JSON.stringify(THREE, null, 2);
  for (const image of imagesOf(THREE)) {
    const range = rangeOfPointer(text, image.path);
    assert.ok(range, image.path);
    assert.deepEqual(JSON.parse(text.slice(range.start, range.end)), at(THREE, image.path), `${image.path} selects its image`);
  }
  assert.deepEqual(imagesOf(THREE.blocks).map((i) => i.path), ['/0', '/1/child', '/2/slots/media/0']);
  assert.deepEqual(imagesOf('not a doc'), []);
});

test('only data: images and web addresses get a preview; a local path is shown as text', () => {
  assert.deepEqual(imagesOf(THREE).map((i) => previewable(i.src)), [false, true, true]);
  assert.equal(previewable('javascript:alert(1)'), false);
  assert.equal(previewable('data:text/html,<p>x</p>'), false);
});
