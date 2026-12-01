import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readMarkdown, toMarkdown } from './index.js';

const ROUND_TRIP = { mode: 'round-trip' };
const keysOf = (markdown) => readMarkdown(markdown).front?.keys;
const blocks = [{ type: 'paragraph', content: [{ type: 'text', value: 'Body.' }] }];

test('true, false and plain decimals read into keys as JSON values', () => {
  assert.deepEqual(keysOf('---\ntitle: Post\ndraft: true\nweight: 10\n---'), { title: 'Post', draft: true, weight: 10 });
  assert.deepEqual(keysOf('---\npublished: false\nversion: 1.5\nshift: -3\nzero: 0\n---\nText\n'), { published: false, version: 1.5, shift: -3, zero: 0 });
  assert.deepEqual(keysOf("---\nquoted: 'true'\nid: \"10\"\n---\n"), { quoted: 'true', id: '10' });
});

test('other YAML forms, and a title that is not a string, still leave keys unset', () => {
  for (const front of ['x: yes', 'x: null', 'x: ~', 'x: True', 'x: 1e3', 'x: 010', 'x: 0x1f', 'x: .5', 'x: 1_000', 'x: true # note', 'title: 10', 'title: true']) {
    assert.equal(keysOf(`---\n${front}\n---\nText\n`), null, front);
  }
});

test('round-trip writes meta true, false and numbers as themselves and reads them back equal', () => {
  const doc = { title: 'Post', meta: { draft: true, hidden: false, weight: 10, version: 1.5, shift: -3, label: '10' }, blocks };
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(lost, []);
  assert.ok(markdown.startsWith("---\ntitle: Post\ndraft: true\nhidden: false\nweight: 10\nversion: 1.5\nshift: -3\nlabel: '10'\n---\n"), markdown);
  assert.deepEqual(keysOf(markdown), { title: 'Post', ...doc.meta });
  const one = toMarkdown({ meta: { draft: true }, blocks }, ROUND_TRIP);
  assert.match(one.markdown, /^---\ndraft: true\n---\n/);
  assert.deepEqual(keysOf(one.markdown), { draft: true });
});

test('a number that would not read back, or a title that is not a string, is still lost', () => {
  const { lost } = toMarkdown({ title: 7, meta: { big: 1e21, tiny: 1e-7, nan: NaN, neg: -0, ok: 2 }, blocks }, ROUND_TRIP);
  assert.deepEqual(lost.map((l) => l.path), ['/title', '/meta/big', '/meta/tiny', '/meta/nan', '/meta/neg']);
});
