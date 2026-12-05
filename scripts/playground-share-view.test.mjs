// A share link carries the writer's view (the open pane or format tab, the selected block, the
// preview's top block) in the fragment, and a reviewer's page opens on it; each part is checked on load.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeShare, encodeShare } from './playground/share.js';
import { splitView, tabView, viewIn, viewTab, withView } from './playground/share-view.js';
import { splitFlavor, withFlavor } from './playground/outputs.js';
import { splitSlide, slideHash } from './playground/present.js';

const formats = ['html', 'email', 'markdown', 'text', 'latex'];
const doc = { title: 'Notes', blocks: [{ type: 'heading', level: 1, text: 'One' }, { type: 'paragraph', text: 'a' }, { type: 'paragraph', text: 'b' }, { type: 'paragraph', text: 'c' }, { type: 'list', items: [{ blocks: [{ type: 'paragraph', text: 'd' }] }] }] };
const text = JSON.stringify(doc);

test('a link made with the Lint pane, format markdown and /blocks/3 selected opens on the same view', async () => {
  const hash = withView(await encodeShare(text, { compress: false }), { pane: 'lint', format: 'markdown', block: '/blocks/3', top: '/blocks/2' }, { formats });
  assert.match(hash, /&view=pane:lint,format:markdown,block:\/blocks\/3,top:\/blocks\/2$/);
  const { hash: rest, view } = splitView(hash, formats);
  assert.equal(await decodeShare(rest), text, 'the doc still opens');
  assert.deepEqual(view, { pane: 'lint', format: 'markdown', block: '/blocks/3', top: '/blocks/2' });
  assert.deepEqual(viewIn(view, doc), view, 'every path is still in the doc');
  assert.equal(viewTab(view), 'lint', 'the pane is the open tab');
  assert.equal(viewTab({ format: 'markdown' }), 'markdown');
});

test('the open tab becomes the pane or the format', () => {
  assert.deepEqual(tabView('lint', formats), { pane: 'lint' });
  assert.deepEqual(tabView('markdown', formats), { format: 'markdown' });
  assert.deepEqual(withView('#doc=json.e30', { ...tabView('nope', formats) }, { formats }), '#doc=json.e30');
});

test('an unknown pane or format falls back to the default, and a path gone since is ignored', () => {
  const { view } = splitView('#doc=json.e30&view=pane:secret,format:docx,block:/blocks/9,top:/blocks/1', formats);
  assert.deepEqual(view, { block: '/blocks/9', top: '/blocks/1' });
  assert.equal(viewTab(view), 'render');
  assert.deepEqual(viewIn(view, doc), { top: '/blocks/1' }, '/blocks/9 is not in the doc');
  assert.deepEqual(viewIn({ block: '/blocks/4/items/0/blocks/0' }, doc), { block: '/blocks/4/items/0/blocks/0' }, 'a nested block holds');
  assert.deepEqual(viewIn({ block: '/blocks/4/items/0' }, doc), {}, 'a list item is not a block');
  for (const bad of ['block:/blocks/1/../2', 'block:blocks/1', 'block:/blocks/01', 'top:/__proto__/0', 'pane:<b>', 'pane']) {
    assert.deepEqual(splitView(`#doc=json.e30&view=${bad}`, formats).view, {}, bad);
  }
});

test('an old link without a view opens as before', async () => {
  const old = await encodeShare(text, { compress: false });
  assert.deepEqual(splitView(old, formats), { hash: old, view: null });
  assert.equal(await decodeShare(splitView(old, formats).hash), text);
});

test('the view sits between the flavour and a slide, and each field splits back off', async () => {
  const doc0 = await encodeShare(text, { compress: false });
  const hash = slideHash(withView(withFlavor(doc0, 'github'), { pane: 'check' }, { formats }), 3);
  const { hash: noSlide, slide } = splitSlide(hash);
  const { hash: viewless, view } = splitView(noSlide, formats);
  const { hash: rest, flavor } = splitFlavor(viewless);
  assert.equal(slide, 3);
  assert.deepEqual(view, { pane: 'check' });
  assert.equal(flavor, 'github');
  assert.equal(rest, doc0);
});

test('Include my view off leaves no view in the link', async () => {
  const hash = await encodeShare(text, { compress: false });
  assert.equal(withView(hash, { pane: 'lint', block: '/blocks/3' }, { formats, include: false }), hash);
  assert.equal(splitView(withView(hash, {}, { formats }), formats).view, null, 'an empty view adds nothing');
  assert.equal(withView(hash, { pane: 'render', top: '/blocks/0' }, { formats }), hash, 'the default view adds nothing');
});

test('a link over the cap drops the view first', async () => {
  const hash = await encodeShare(text, { compress: false });
  const base = 'https://example.test/playground/';
  const view = { pane: 'lint', format: 'markdown', block: '/blocks/3' };
  const whole = withView(hash, view, { formats, base, limit: 8000 });
  assert.notEqual(whole, hash, 'under the cap the view rides along');
  assert.equal(withView(hash, view, { formats, base, limit: base.length + hash.length + 5 }), hash, 'over the cap only the doc is left');
  assert.equal(withView(hash, view, { formats, base, limit: base.length + whole.length }), whole, 'at the cap exactly the view still fits');
});
