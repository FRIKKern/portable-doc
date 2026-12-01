import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readMarkdown, toMarkdown } from './index.js';

const ROUND_TRIP = { mode: 'round-trip' };
const keysOf = (markdown) => readMarkdown(markdown).front?.keys;
const blocks = [{ type: 'paragraph', content: [{ type: 'text', value: 'Body.' }] }];

test('true, false and a plain number read into keys as their JSON values, beside the title', () => {
  assert.deepEqual(keysOf('---\ntitle: Post\ndraft: true\nweight: 10\n---'), { title: 'Post', draft: true, weight: 10 });
  assert.deepEqual(keysOf('---\nhidden: false\nversion: 1.5\nshift: -2\nzero: 0\n---\nText\n'), { hidden: false, version: 1.5, shift: -2, zero: 0 });
  assert.deepEqual(readMarkdown('---\ndraft: true\n---\nText\n').blocks.map((b) => b.type), ['paragraph']);
});

test('other YAML forms, and a title that is not a string, still leave keys unset', () => {
  for (const front of ['x: yes', 'x: True', 'x: null', 'x: ~', 'x: 1e3', 'x: 007', 'x: 1.50', 'x: -0', 'x: 0x1f', 'x: .5', 'x: +1', 'x: true # note', 'title: 10', 'title: true']) {
    assert.equal(keysOf(`---\nauthor: Ada\n${front}\n---\nText\n`), null, front);
  }
});

test('round-trip writes meta true, false and numbers bare and reads them back equal', () => {
  const doc = { title: 'Post', meta: { draft: true, hidden: false, weight: 10, version: 1.5, shift: -2, label: 'true', count: '12' }, blocks };
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(lost, []);
  assert.ok(markdown.startsWith('---\ntitle: Post\ndraft: true\nhidden: false\nweight: 10\nversion: 1.5\nshift: -2\n'), markdown);
  assert.deepEqual(keysOf(markdown), { title: 'Post', ...doc.meta });
  assert.deepEqual(keysOf(toMarkdown({ meta: { draft: true }, blocks }, ROUND_TRIP).markdown), { draft: true });
});

test('a number import cannot read back, or a title that is not a string, is still lost', () => {
  const { lost } = toMarkdown({ title: true, meta: { big: 1e21, tiny: 1e-7, neg: -0, nil: null }, blocks }, ROUND_TRIP);
  assert.deepEqual(lost.map((l) => l.path), ['/title', '/meta/big', '/meta/tiny', '/meta/neg', '/meta/nil']);
});
