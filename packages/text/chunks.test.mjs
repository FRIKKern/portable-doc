// toChunks cuts a doc into sections for a search or embedding index: one chunk per heading and the
// blocks after it up to the next heading, the text before the first heading one chunk with an
// empty path, a long section split between blocks. Every doc here is synthetic.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toChunks, toPlainText } from './index.js';

const p = (text) => ({ type: 'paragraph', text });
const h = (level, text, id) => ({ type: 'heading', level, text, ...(id ? { id } : {}) });
const words = (n, word) => Array.from({ length: n }, () => word).join(' ');
const lines = (chunks) => chunks.map((c) => `${JSON.stringify(c)}\n`).join('');

test('an intro, two h2 sections and an h3 give four chunks with their path, anchor, level, text and words', () => {
  const doc = {
    title: 'Harbour guide',
    blocks: [
      p('Welcome aboard.'),
      h(2, 'Tides'),
      p('Tides turn twice a day.'),
      { type: 'code', value: 'make tide' },
      h(3, 'Spring tides', 'spring'),
      p('Highest at full moon.'),
      h(2, 'Tides'),
      { type: 'paragraph', content: [{ type: 'text', value: 'Ask the ' }, { type: 'text', value: 'master', marks: [{ type: 'link', attrs: { href: 'https://example.com/master' } }] }] },
    ],
  };
  const chunks = toChunks(doc);
  assert.deepEqual(chunks.map(({ path, anchor, level, words: n }) => ({ path, anchor, level, words: n })), [
    { path: [], anchor: null, level: 0, words: 2 },
    { path: ['Tides'], anchor: 'tides', level: 2, words: 8 },
    { path: ['Tides', 'Spring tides'], anchor: 'spring', level: 3, words: 6 },
    { path: ['Tides'], anchor: 'tides-2', level: 2, words: 5 },
  ]);
  assert.equal(chunks[1].text, toPlainText(doc.blocks.slice(1, 4)), 'plain text as toPlainText writes it');
  assert.match(chunks[1].text, /make tide/, 'code kept');
  assert.deepEqual(chunks.map((c) => c.links), [[], [], [], ['https://example.com/master']]);
  assert.ok(chunks.every((c) => !('part' in c) && !('of' in c)), 'a whole section has no part');
});

test('a 900-word section with maxWords 400 splits into three parts between blocks', () => {
  const blocks = [h(2, 'Long read'), ...Array.from({ length: 9 }, (_, i) => p(words(100, `w${i}`)))];
  const chunks = toChunks(blocks, { maxWords: 400 });
  assert.deepEqual(chunks.map((c) => [c.part, c.of, c.words]), [[1, 3, 302], [2, 3, 400], [3, 3, 200]]);
  assert.ok(chunks.every((c) => c.anchor === 'long-read' && c.path.join() === 'Long read'));
  // No block is cut: each paragraph's words are in one part only.
  for (let i = 0; i < 9; i++) assert.equal(chunks.filter((c) => c.text.includes(`w${i}`)).length, 1, `paragraph ${i}`);
  assert.equal(toChunks(blocks).length, 3, '400 unless given');
});

test('maxWords is a whole number from 1 to 100000', () => {
  for (const bad of [0, 1.5, '400', 100001, -1]) assert.throws(() => toChunks([p('a')], { maxWords: bad }), TypeError);
  assert.equal(toChunks([p('one two')], { maxWords: 1 }).length, 1, 'a block over the cap is a part of its own');
});

test('a heading holding quotes, a backslash, a newline and a line separator is one valid JSON line', () => {
  const text = 'Say "hi" \\ back\nnext line and } {"path": [] }';
  const out = lines(toChunks([h(2, text), p('Body "quoted".')]));
  assert.equal(out.split('\n').length, 2, 'one line and the final newline');
  const [chunk] = out.trimEnd().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(chunk.path, [text]);
  assert.match(chunk.text, /Body "quoted"\./);
});

test('an empty doc gives no chunks; a doc with no headings is one chunk with an empty path', () => {
  assert.deepEqual(toChunks({ blocks: [] }), []);
  assert.deepEqual(toChunks(null), []);
  assert.deepEqual(toChunks([p('Only words.')]).map((c) => [c.path, c.anchor, c.level]), [[[], null, 0]]);
});

test('a 2 MB hostile doc finishes under 1 s: repeated headings, deep nesting and markup as words', () => {
  const hostile = '<script>"\\\n</script> *a* [x](y)  ';
  const blocks = [];
  let deep = { type: 'paragraph', content: [{ type: 'text', value: 'deep', marks: [{ type: 'link', attrs: { href: 'https://example.com/deep' } }] }] };
  for (let i = 0; i < 200; i++) deep = { type: 'callout', tone: 'info', content: [deep] };
  blocks.push(deep);
  const pair = [h(2, hostile), p(`${hostile} ${words(20, 'tide')}`)];
  const pairs = Math.ceil(2_000_000 / JSON.stringify(pair).length);
  for (let i = 0; i < pairs; i++) blocks.push(structuredClone(pair[0]), structuredClone(pair[1]));
  const out = underBudget(1000, () => lines(toChunks(blocks)));
  assert.ok(JSON.stringify(blocks).length >= 2_000_000);
  const rows = out.trimEnd().split('\n');
  assert.equal(rows.length, (blocks.length - 1) / 2 + 1);
  const last = JSON.parse(rows.at(-1));
  assert.equal(last.anchor, `script-script-a-x-y-${rows.length - 1}`, 'the nth repeat takes -n');
  assert.deepEqual(JSON.parse(rows[0]).links, ['https://example.com/deep']);
});
