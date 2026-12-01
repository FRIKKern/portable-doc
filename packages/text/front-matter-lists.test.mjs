import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readMarkdown, toMarkdown } from './index.js';

const ROUND_TRIP = { mode: 'round-trip' };
const keysOf = (markdown) => readMarkdown(markdown).front?.keys;

test('a flow list and a block list of plain strings both read into keys as an array', () => {
  assert.deepEqual(keysOf('---\ntags: [docs, guide]\n---\nText\n'), { tags: ['docs', 'guide'] });
  assert.deepEqual(keysOf('---\ntitle: T\ntags:\n  - docs\n  - guide\nauthor: Ada\n---\nText\n'), { title: 'T', tags: ['docs', 'guide'], author: 'Ada' });
  assert.deepEqual(keysOf("---\ntags: ['a, b', \"c\", 'it''s']\n---\n"), { tags: ['a, b', 'c', "it's"] });
  assert.deepEqual(keysOf('---\ntags: []\n---\n'), { tags: [] });
  assert.deepEqual(readMarkdown('---\ntags: [docs, guide]\n---\nText\n').blocks.map((b) => b.type), ['paragraph']);
});

test('a list that is not all plain strings, or a list as the title, leaves keys unset', () => {
  for (const front of ['tags: [1, {a: b}]', 'tags: [1, 2]', 'tags: [a, [b]]', 'tags: [a, , b]', 'tags: [a] # note', 'tags:', 'tags:\n  - 1', 'tags:\n  - a: b', 'title: [a, b]']) {
    assert.equal(keysOf(`---\n${front}\n---\nText\n`), null, front);
  }
});

test('round-trip writes a meta list of strings as tags: [a, b] and reads it back equal', () => {
  const doc = { title: 'Guide', meta: { tags: ['docs', 'guide'], odd: ['a, b', "it's", '', ' x ', 'yes', '#hash'] }, blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Body.' }] }] };
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(lost, []);
  assert.ok(markdown.startsWith('---\ntitle: Guide\ntags: [docs, guide]\n'), markdown);
  assert.deepEqual(keysOf(markdown), { title: 'Guide', ...doc.meta });
  assert.match(toMarkdown(doc, { frontMatter: true }), /^---\ntitle: Guide\ntags: \[docs, guide\]\n/);
});

test('a list with a value that is not a string, or a title list, is still lost', () => {
  const blocks = [{ type: 'paragraph', content: [{ type: 'text', value: 'Body.' }] }];
  const { lost } = toMarkdown({ title: ['a'], meta: { n: ['a', 1], m: [['a']] }, blocks }, ROUND_TRIP);
  assert.deepEqual(lost.map((l) => [l.path, l.reason]), [['/title', 'front_matter'], ['/meta/n', 'front_matter'], ['/meta/m', 'front_matter']]);
});
