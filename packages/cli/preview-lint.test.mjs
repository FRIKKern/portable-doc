import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { startPreview } from './preview.js';
import { lintBox, lintCount } from './preview-lint.js';
import { load } from './shared.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-preview-lint-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const heading = (level, text) => ({ type: 'heading', level, text });
const messy = {
  blocks: [
    heading(2, 'Setup'),
    heading(4, 'Fuel'),
    { type: 'image', src: '/img/harbour.jpg' },
    { type: 'image', src: '/img/boat.jpg', alt: '<IMG_1.jpg>' },
  ],
};
const clean = { blocks: [heading(2, 'Setup'), heading(3, 'Fuel'), { type: 'image', src: '/img/harbour.jpg', alt: 'The harbour at dawn' }] };

test('lintBox lists each lint problem with its fix, escaped; a clean doc gives nothing', () => {
  const box = lintBox(messy);
  assert.match(box, /<h2>For readers: 3 problems lint finds<\/h2>/);
  assert.ok(box.includes('<li><p>heading-jump at /blocks/1: h2 is followed by h4; make it h3</p></li>'), box);
  assert.ok(box.includes('<li><p>image-alt at /blocks/2: the image has no alt text; say what it shows in alt</p></li>'), box);
  assert.ok(box.includes('alt-filename at /blocks/3: the alt text &#60;IMG_1.jpg&#62; is a file name'), box);
  assert.doesNotMatch(box, /<IMG_1/);
  assert.equal(lintCount(messy), 3);
  assert.equal(lintBox(messy.blocks), box, 'a bare list of blocks reads the same');
  assert.equal(lintBox(clean), '');
  assert.equal(lintCount(clean), 0);
});

test('preview shows the box above the page and drops it once a save fixes the doc', async () => {
  const file = path.join(tmp, 'notes.json');
  fs.writeFileSync(file, JSON.stringify(messy));
  let changed;
  const watch = (_folder, onChange) => ((changed = onChange), Object.assign(new EventEmitter(), { close() {} }));
  const renderHtml = async () => ({ html: '<p>Rendered.</p>' });
  const session = await startPreview({ file, port: 0, load, renderHtml, io: { stdout() {}, stderr() {} }, watch });
  const page = async () => (await fetch(session.url)).text();
  try {
    const before = await page();
    assert.match(before, /<section class="pd-problems pd-lint" role="status">\n<h2>For readers: 3 problems/);
    assert.ok(before.indexOf('pd-lint') < before.indexOf('<p>Rendered.</p>'), 'the box is above the page');
    assert.doesNotMatch(before, /so this version is not shown/);

    fs.writeFileSync(file, JSON.stringify(clean));
    changed('change', 'notes.json');
    let now = before;
    for (let i = 0; i < 250 && now.includes('pd-lint'); i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      now = await page();
    }
    assert.doesNotMatch(now, /pd-lint|For readers/);
    assert.match(now, /<p>Rendered\.<\/p>/);
  } finally {
    await session.close();
  }
});

test('a doc that does not validate shows explain\'s errors and no lint box', async () => {
  const file = path.join(tmp, 'broken.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [heading(2, 'Setup'), heading(4, 'Fuel'), 5] }));
  const watch = () => Object.assign(new EventEmitter(), { close() {} });
  const session = await startPreview({ file, port: 0, load, renderHtml: async () => ({ html: '' }), io: { stdout() {}, stderr() {} }, watch });
  try {
    const html = await (await fetch(session.url)).text();
    assert.match(html, /so this version is not shown/);
    assert.doesNotMatch(html, /For readers/);
  } finally {
    await session.close();
  }
});
