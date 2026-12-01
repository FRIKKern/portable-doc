import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readMarkdown, toMarkdown } from './index.js';

const ROUND_TRIP = { mode: 'round-trip' };
const keysOf = (markdown) => readMarkdown(markdown).front?.keys;
const blocks = [{ type: 'paragraph', content: [{ type: 'text', value: 'Body.' }] }];

test('true, false and plain numbers read into keys as their values, beside the title', () => {
  assert.deepEqual(keysOf('---\ntitle: Post\ndraft: true\nweight: 10\n---'), { title: 'Post', draft: true, weight: 10 });
  assert.deepEqual(keysOf('---\npublished: false\nversion: 1.5\nshift: -2\nzero: 0\n---\nText\n'), { published: false, version: 1.5, shift: -2, zero: 0 });
  assert.deepEqual(keysOf("---\nquoted: 'true'\ncount: \"10\"\n---\n"), { quoted: 'true', count: '10' });
  assert.deepEqual(readMarkdown('---\ndraft: true\n---\nText\n').blocks.map((b) => b.type), ['paragraph']);
});

test('other YAML forms still leave keys unset, and so does a title that is not a string', () => {
  for (const front of ['x: yes', 'x: null', 'x: ~', 'x: True', 'x: 007', 'x: 1e3', 'x: 0x1f', 'x: .5', 'x: +1', 'x: 1.', 'x: 12345678901234567890', 'x: true # c', 'title: 10', 'title: true']) {
    assert.equal(keysOf(`---\n${front}\n---\nText\n`), null, front);
  }
});

test('round-trip writes meta true, false and numbers bare, and reads them back equal', () => {
  const doc = { title: 'Post', meta: { draft: true, hidden: false, weight: 10, version: 1.5, shift: -2 }, blocks };
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(lost, []);
  assert.ok(markdown.startsWith('---\ntitle: Post\ndraft: true\nhidden: false\nweight: 10\nversion: 1.5\nshift: -2\n---\n'), markdown);
  assert.deepEqual(keysOf(markdown), { title: 'Post', ...doc.meta });
  assert.match(toMarkdown(doc, { frontMatter: true }), /^---\ntitle: Post\ndraft: true\n/);
});

test('a number that would not read back as itself, or a title that is not a string, is still lost', () => {
  const { lost } = toMarkdown({ title: true, meta: { big: 1e21, unsafe: 2 ** 60, tiny: 5e-7, nan: NaN, neg: -0 }, blocks }, ROUND_TRIP);
  assert.deepEqual(lost.map((l) => [l.path, l.reason]), [['/title', 'front_matter'], ['/meta/big', 'front_matter'], ['/meta/unsafe', 'front_matter'], ['/meta/tiny', 'front_matter'], ['/meta/nan', 'front_matter'], ['/meta/neg', 'front_matter']]);
});
