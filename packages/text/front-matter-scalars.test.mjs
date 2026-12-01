import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readMarkdown, toMarkdown } from './index.js';

const ROUND_TRIP = { mode: 'round-trip' };
const keysOf = (markdown) => readMarkdown(markdown).front?.keys;
const blocks = [{ type: 'paragraph', content: [{ type: 'text', value: 'Body.' }] }];

test('true, false and plain decimals read into keys as JSON values beside the title', () => {
  assert.deepEqual(keysOf('---\ntitle: Post\ndraft: true\nweight: 10\n---'), { title: 'Post', draft: true, weight: 10 });
  assert.deepEqual(keysOf('---\npublished: false\nversion: 1.5\noffset: -3\nzero: 0\nnote: 10 # sort order\n---\nText\n'), { published: false, version: 1.5, offset: -3, zero: 0, note: 10 });
  assert.deepEqual(readMarkdown('---\ndraft: true\n---\nText\n').blocks.map((b) => b.type), ['paragraph']);
  assert.deepEqual(keysOf("---\nquoted: '10'\nsaid: \"true\"\n---\n"), { quoted: '10', said: 'true' });
});

test('other YAML forms, a number that would not read back as written, or a title not a string, still leave keys unset', () => {
  for (const front of ['x: yes', 'x: True', 'x: null', 'x: ~', 'x: 1e3', 'x: 010', 'x: 1.0', 'x: +1', 'x: .5', 'x: 0x1f', 'x: 1_000', 'x: 12345678901234567890', 'title: 10', 'title: true']) {
    assert.equal(keysOf(`---\n${front}\n---\nText\n`), null, front);
  }
});

test('round-trip writes a meta true, false or number as is and reads it back equal', () => {
  const meta = { draft: true, hidden: false, weight: 10, version: 1.5, offset: -3, label: '10' };
  const { markdown, lost } = toMarkdown({ title: 'Post', meta, blocks }, ROUND_TRIP);
  assert.deepEqual(lost, []);
  assert.ok(markdown.startsWith("---\ntitle: Post\ndraft: true\nhidden: false\nweight: 10\nversion: 1.5\noffset: -3\nlabel: '10'\n---\n"), markdown);
  assert.deepEqual(keysOf(markdown), { title: 'Post', ...meta });
  assert.deepEqual(keysOf(toMarkdown({ meta: { draft: true }, blocks }, ROUND_TRIP).markdown), { draft: true });
});

test('a number front matter cannot write as itself, a title not a string, or null is still lost', () => {
  const { lost } = toMarkdown({ title: 7, meta: { big: 1e21, tiny: 1e-7, neg: -0, inf: Infinity, nan: NaN, none: null }, blocks }, ROUND_TRIP);
  assert.deepEqual(lost.map((l) => l.path), ['/title', '/meta/big', '/meta/tiny', '/meta/neg', '/meta/inf', '/meta/nan', '/meta/none']);
});
