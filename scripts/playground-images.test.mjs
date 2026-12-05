// The playground's Images pane: every image block in document order (in cards and figures too) with
// its alt, the caption of its figure and its declared size, flagged with lint's own image-alt,
// alt-filename and alt-long problems; Set alt writes the alt into the JSON and clears the flag,
// "Only flagged images" hides the rest, and a click on an image selects its block in the JSON.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { bundlePlayground } from './playground/build.mjs';
import { setField } from './playground/block-form.js';
import { IMAGE_RULES, imagesOf, imagesShown } from './playground/images.js';
import { lintOf } from './playground/lint.js';

const DOC = {
  blocks: [
    { type: 'image', src: 'pics/boats.png', width: 640, height: 480 },
    { type: 'card', slots: { media: [{ type: 'image', src: 'https://example.com/IMG_01.png', alt: 'IMG_01.png' }] } },
    { type: 'figure', caption: 'The harbour at noon', child: { type: 'image', src: 'data:image/png;base64,iVBORw0KGgo=', alt: 'Fishing boats moored in the harbour' } },
  ],
};
const TEXT = JSON.stringify(DOC, null, 2);
const ALT = 'A red fishing boat at the quay';

test('three images are listed in order, with alt, caption, size and lint\'s own image problems', () => {
  const images = imagesOf(DOC);
  assert.deepEqual(images.map((i) => [i.path, i.alt, i.caption, i.width, i.height, i.shown]), [
    ['/blocks/0', '', '', '640', '480', false],
    ['/blocks/1/slots/media/0', 'IMG_01.png', '', '', '', true],
    ['/blocks/2/child', 'Fishing boats moored in the harbour', 'The harbour at noon', '', '', true],
  ]);
  assert.deepEqual(images.map((i) => i.problems.map((p) => p.rule)), [['image-alt'], ['alt-filename'], []]);
  const fromLint = lintOf(DOC, Infinity).list.filter((p) => IMAGE_RULES.includes(p.rule)).map((p) => [p.path, p.rule, p.message]);
  assert.deepEqual(images.flatMap((i) => i.problems.map((p) => [i.path, p.rule, p.message])), fromLint, 'the words are lint\'s, not a copy');
});

test('setting the first image\'s alt clears its flag; the filter keeps only flagged images', () => {
  const set = setField(TEXT, '/blocks/0', 'alt', ALT);
  assert.equal(set.error, undefined);
  const fixed = imagesOf(JSON.parse(TEXT.slice(0, set.start) + set.replacement + TEXT.slice(set.end)));
  assert.deepEqual([fixed[0].alt, fixed[0].problems], [ALT, []]);
  assert.deepEqual(imagesShown(imagesOf(DOC), true).map((i) => i.path), ['/blocks/0', '/blocks/1/slots/media/0']);
  assert.deepEqual(imagesShown(fixed, true).map((i) => i.path), ['/blocks/1/slots/media/0']);
  assert.equal(imagesShown(fixed, false).length, 3);
});

test('a bare blocks array gives /n paths, and a rule the Settings leave out flags nothing', () => {
  assert.deepEqual(imagesOf(DOC.blocks).map((i) => i.path), ['/0', '/1/slots/media/0', '/2/child']);
  assert.deepEqual(imagesOf(DOC, { skip: new Set(['image-alt']) }).map((i) => i.problems.length), [0, 1, 0]);
  assert.deepEqual([imagesOf(null), imagesOf({ blocks: [{ type: 'paragraph', content: [] }] })], [[], []]);
});

const pages = [];
after(() => pages.forEach((window) => window.close()));

test('the page lists the images, sets an alt into the JSON, filters flagged ones and selects a clicked image', async () => {
  const dom = new JSDOM('<!doctype html><div id="playground"></div><script type="application/json" id="pd-examples"></script>', { url: 'https://playground.example/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const { document } = window;
  pages.push(window);
  document.getElementById('pd-examples').textContent = JSON.stringify([{ id: 'one', group: 'Block types', label: 'One', doc: { blocks: [{ type: 'divider' }] } }]);
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  window.document.execCommand = () => false; // jsdom has none; editing.js falls back to setRangeText
  Object.assign(window, { TextDecoder, TextEncoder });
  window.eval(bundlePlayground().toString('utf8'));
  const until = async (check, what) => {
    for (let i = 0; i < 2_000; i++) {
      if (check()) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.fail(`the page never showed ${what}`);
  };
  const area = () => document.querySelector('textarea[aria-label="PortableDoc JSON"]');
  const items = () => [...document.querySelectorAll('.pg-images-pane .pg-images > li')];
  await until(area, 'the editor');
  Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(area(), TEXT);
  area().dispatchEvent(new window.Event('input', { bubbles: true }));
  await until(() => items().length === 3, 'three images');
  assert.deepEqual(items().map((li) => li.dataset.state), ['image-flagged', 'image-flagged', 'image']);
  assert.deepEqual(items().map((li) => [...li.querySelectorAll('[data-rule]')].map((p) => p.dataset.rule).join()), ['image-alt', 'alt-filename', '']);
  assert.match(items()[2].textContent, /caption: The harbour at noon/);
  assert.equal(items()[0].querySelector('img'), null, 'a local path is named, not loaded');

  const field = items()[0].querySelector('input[name="alt"]');
  field.value = ALT;
  items()[0].querySelector('button[type="submit"]').click();
  await until(() => items()[0]?.dataset.state === 'image', 'the first image unflagged');
  assert.equal(JSON.parse(area().value).blocks[0].alt, ALT, 'the alt is in the JSON');

  const only = [...document.querySelectorAll('.pg-images-pane input[type="checkbox"]')][0];
  only.click();
  await until(() => items().length === 1, 'only the flagged image');
  assert.match(items()[0].textContent, /IMG_01\.png/);
  only.click();
  await until(() => items().length === 3, 'every image again');

  items()[2].querySelector('.pg-jump').click();
  const picked = JSON.parse(area().value.slice(area().selectionStart, area().selectionEnd));
  assert.equal(picked.alt, 'Fishing boats moored in the harbour', 'the figure\'s image block is selected in the JSON');
});
