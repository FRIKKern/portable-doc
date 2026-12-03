// toChunks writes a doc as JSON lines for a search or embedding index: one line per section, cut as
// the section tool cuts it, with its heading path, anchor, plain text, words and links, a long
// section split between blocks, and every string JSON-escaped.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toChunks, toPlainText } from './index.js';

const t = (value, marks) => [{ type: 'text', value, ...(marks ? { marks } : {}) }];
const p = (value) => ({ type: 'paragraph', content: t(value) });
const h = (level, value, id) => ({ type: 'heading', level, content: t(value), ...(id ? { id } : {}) });
const lines = (out) => out.split('\n').slice(0, -1).map((line) => JSON.parse(line));

test('an intro, two h2 sections and an h3 give four lines, each with its path, anchor, level, text, words and links', () => {
  const link = { type: 'paragraph', content: t('the guide', [{ type: 'link', attrs: { href: 'https://example.com/guide' } }]) };
  const blocks = [p('Welcome to the harbour.'), h(2, 'Tides'), p('Tides turn twice a day.'), link, h(2, 'Boats', 'boats'), p('Moor at the north pier.'), h(3, 'Tides'), { type: 'code', value: 'make tide  \n' }];
  const out = toChunks({ title: 'Harbour', blocks });
  assert.ok(out.endsWith('}\n'));
  const got = lines(out);
  assert.deepEqual(
    got.map(({ path, anchor, level, words, links }) => ({ path, anchor, level, words, links })),
    [
      { path: [], anchor: null, level: 0, words: 4, links: [] },
      { path: ['Tides'], anchor: 'tides', level: 2, words: 9, links: ['https://example.com/guide'] },
      // The h2 holds its h3, as the section tool cuts it; the repeated "Tides" takes -2.
      { path: ['Boats'], anchor: 'boats', level: 2, words: 9, links: [] },
      { path: ['Boats', 'Tides'], anchor: 'tides-2', level: 3, words: 3, links: [] },
    ],
  );
  // Each text is the section's plain text as toPlainText writes its blocks, code kept as written.
  assert.deepEqual(got.map((c) => c.text), [blocks.slice(0, 1), blocks.slice(1, 4), blocks.slice(4), blocks.slice(6)].map((b) => toPlainText(b).replace(/\n$/, '')));
  assert.ok(got[3].text.endsWith('make tide  '), 'code keeps its spaces');
  assert.ok(got.every((c) => !('part' in c)), 'a short section is whole');
});

test('a 900-word section with maxWords 400 splits between blocks into three parts', () => {
  const words = (n, at) => p(Array.from({ length: n }, (_, i) => `w${at + i}`).join(' '));
  const blocks = [h(2, 'Long'), ...Array.from({ length: 9 }, (_, i) => words(100, i * 100))];
  const got = lines(toChunks(blocks, { maxWords: 400 }));
  assert.deepEqual(got.map(({ path, anchor, part, of, words }) => ({ path, anchor, part, of, words })), [
    { path: ['Long'], anchor: 'long', part: 1, of: 3, words: 301 },
    { path: ['Long'], anchor: 'long', part: 2, of: 3, words: 400 },
    { path: ['Long'], anchor: 'long', part: 3, of: 3, words: 200 },
  ]);
  // Cut between blocks: every word once, in order.
  assert.deepEqual(got.flatMap((c) => c.text.match(/w\d+/g)), Array.from({ length: 900 }, (_, i) => `w${i}`));
  assert.equal(toChunks(blocks), toChunks(blocks, { maxWords: 400 }), '400 words unless given');
  assert.equal(lines(toChunks(blocks, { maxWords: 1000 })).length, 1);
  for (const bad of [0, 1.5, 100001, '400']) assert.throws(() => toChunks(blocks, { maxWords: bad }), /maxWords must be a whole number from 1 to 100000/);
});

test('a heading holding quotes, a backslash, a newline and a control character is one valid JSON line', () => {
  const nasty = 'say "hi"\\ \n"},{"path":["x"]} \u0000 \u2028';
  const out = toChunks([h(2, nasty), p(nasty)]);
  assert.equal(out.split('\n').length, 2, 'one line and its end');
  const [chunk] = lines(out);
  assert.equal(chunk.path.length, 1);
  assert.equal(chunk.path[0], toPlainText([h(2, nasty)]).trim());
  assert.ok(chunk.text.includes('"},{"path":["x"]}'));
  assert.deepEqual(Object.keys(chunk), ['path', 'anchor', 'level', 'text', 'words', 'links']);
});

test('a doc with no blocks gives nothing, and one with no heading one chunk with an empty path', () => {
  assert.equal(toChunks([]), '');
  assert.equal(toChunks({}), '');
  assert.deepEqual(lines(toChunks([p('Only words.')])).map((c) => [c.path, c.anchor, c.text]), [[[], null, 'Only words.']]);
});

test('a 2 MB hostile doc of markup, repeated headings and every level is written in under 1 s of CPU', () => {
  const evil = '"\\\n\u2028</script>{"a":1}\u0000 ';
  const blocks = [];
  for (let i = 0, size = 0; size < 2e6; i++, size += 200) blocks.push(h((i % 6) + 1, evil), p(`${evil.repeat(3)} w${i}`));
  const out = underBudget(1000, () => toChunks(blocks));
  const got = lines(out);
  assert.equal(got.length, blocks.length / 2);
  assert.equal(new Set(got.map((c) => c.anchor)).size, got.length, 'each anchor once');
  assert.deepEqual(got[5].path.length, 6);
});
