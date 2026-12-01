// A README's <details><summary>…</summary> … </details> imports as an expandable block holding the
// Markdown between its tags as blocks; one never closed reads as any HTML block does.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_DEPTH, validate } from '@portable-doc/validate';
import { fromMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const read = (md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true }, md);
  return blocks;
};

test('a details with a summary and a list is an expandable with that summary and the list in its blocks', () => {
  const md = '<details>\n<summary>Install on Windows</summary>\n\n- one\n- two\n\n</details>\n\nAfter.';
  assert.deepEqual(read(md), [
    {
      type: 'expandable',
      summary: 'Install on Windows',
      blocks: [{ type: 'list', ordered: false, items: [{ content: [t('one')] }, { content: [t('two')] }] }],
    },
    p('After.'),
  ]);
});

test('its body reads as blocks: code and a callout', () => {
  const md = '<details>\n<summary>Logs</summary>\n\n```sh\nnpm test\n```\n\n> [!WARNING]\n> Slow.\n\n</details>';
  const [block] = read(md);
  assert.equal(block.type, 'expandable');
  assert.deepEqual(block.blocks.map((b) => b.type), ['code', 'callout']);
  assert.equal(block.blocks[1].tone, 'warning');
});

test('<details open> gives open: true', () => {
  const [block] = read('<details open>\n<summary>Shown</summary>\n\nBody.\n\n</details>');
  assert.deepEqual(block, { type: 'expandable', summary: 'Shown', open: true, blocks: [p('Body.')] });
  // "open" inside a quoted value is no open attribute.
  assert.equal(read('<details class="open">\n<summary>S</summary>\n\nB\n\n</details>')[0].open, undefined);
});

test('a details on one line keeps its inner text as one paragraph', () => {
  assert.deepEqual(read('<details><summary>Title</summary>Some <b>bold</b> words</details>'), [
    { type: 'expandable', summary: 'Title', blocks: [p('Some bold words')] },
  ]);
});

test('nested details nest, paired by depth', () => {
  const md = '<details>\n<summary>Outer</summary>\n\n<details>\n<summary>Inner</summary>\n\nDeep.\n\n</details>\n\nAfter inner.\n\n</details>';
  assert.deepEqual(read(md), [
    {
      type: 'expandable',
      summary: 'Outer',
      blocks: [{ type: 'expandable', summary: 'Inner', blocks: [p('Deep.')] }, p('After inner.')],
    },
  ]);
});

test('a details never closed reads as before', () => {
  assert.deepEqual(read('<details>\n<summary>Never closed</summary>\n\nBody.'), [p('Never closed'), p('Body.')]);
});

test('details nested past MAX_DEPTH keep the deepest as before, and the doc validates', () => {
  const open = '<details>\n<summary>S</summary>\n\n'.repeat(MAX_DEPTH + 2);
  const close = '\n\n</details>'.repeat(MAX_DEPTH + 2);
  const blocks = read(`${open}Core.${close}`);
  let depth = 0;
  for (let b = blocks[0]; b?.type === 'expandable'; b = b.blocks[0]) depth++;
  assert.equal(depth, MAX_DEPTH - 1);
});
