// render --format pandoc-json keeps inline code's spaces. Pandoc's Code holds its string as written, and
// fromPandocJson reads it back so: the writer squeezed each run of spaces in it to one and cut those at its ends,
// so `a  b` came back as `a b` and ` x ` as `x`, and code of spaces alone came back as nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toPandocJson } from './pandoc-json.js';
import { fromPandocJson } from './pandoc-json-import.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content });
/** The Code strings of a written tree, in order. */
const codes = (json) => JSON.parse(json).blocks.flatMap((b) => b.c.filter((n) => n.t === 'Code').map((n) => n.c[1]));
/** The inline code a written tree reads back as. */
const readBack = (json) => fromPandocJson(json).doc.blocks.flatMap((b) => b.content.filter((n) => n.type === 'code').map((n) => n.value));

const SPACED = ['a  b', '  lead', 'trail  ', ' both ', 'x\t=\ty', '   ', 'if (a)    { b }'];

test('inline code keeps its spaces and tabs as written, a code node or a code mark', () => {
  for (const value of SPACED) {
    for (const node of [{ type: 'code', value }, t(value, ['code'])]) {
      const json = toPandocJson([para(t('see '), node, t(' here'))]);
      assert.deepEqual(codes(json), [value], JSON.stringify(node));
      assert.deepEqual(readBack(json), [value], JSON.stringify(node));
    }
  }
});

test("a line end in inline code is one space each, as Pandoc reads one in a code span", () => {
  assert.deepEqual(codes(toPandocJson([para({ type: 'code', value: 'a\nb' })])), ['a b']);
  assert.deepEqual(codes(toPandocJson([para({ type: 'code', value: 'a\r\nb\rc' })])), ['a b c']);
  assert.deepEqual(codes(toPandocJson([para({ type: 'code', value: 'a\n\n b' })])), ['a   b']);
});

test('long inline code full of spaces and line ends is written in linear time', () => {
  const value = `a${' \n\r\n\t'.repeat(50_000)}z`;
  const want = value.replace(/\r\n?|\n/g, ' ');
  assert.deepEqual(underBudget(1000, () => codes(toPandocJson([para({ type: 'code', value })]))), [want]);
});
