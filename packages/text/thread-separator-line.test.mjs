// render --format thread separates posts with a line of just ---. A doc line that is the same three
// dashes (a YAML document marker in code, a paragraph of dashes) gets a zero-width space before it,
// so the thread splits into the posts it was written as, and the dashes still read as they were.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toThread } from './writers/thread.js';

const ZWSP = '​';
const t = (value) => ({ type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const posts = (out) => out.replace(/\n$/, '').split(/^---$/m);
const seen = (s) => s.replaceAll(ZWSP, '');
const YAML = { type: 'code', value: 'name: site\n---\nname: docs' };

test('a code line of --- does not split its post', () => {
  const out = toThread({ blocks: [p(t('Two files in one.')), YAML] });
  const got = posts(out);
  assert.equal(got.length, 2, out);
  assert.match(got[0], / 1\/2\n$/);
  assert.equal(seen(got[1]).trim(), 'name: site\n---\nname: docs 2/2');
});

test('with no numbering, no doc line reads as the line between posts', () => {
  const doc = { blocks: [p(t('Two files in one.')), YAML, p(t('---')), { type: 'list', items: [[t('---')]] }] };
  const out = toThread(doc, { numbering: 'none' });
  assert.equal(posts(out).length, 3, out);
  const lines = seen(out).split('\n');
  assert.equal(lines.filter((l) => l === '---').length, 2 + 2, 'the code line and the paragraph keep their dashes');
  assert.ok(lines.includes('• ---'), 'a list item of dashes is its bullet and the dashes');
});

test('dashes with more or less around them are written as they are', () => {
  const out = toThread({ blocks: [p(t('---- and -- and --- here'))] }, { numbering: 'none' });
  assert.equal(out, '---- and -- and --- here\n');
});
