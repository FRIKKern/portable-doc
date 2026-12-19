// A line ending in " +" is AsciiDoc's hard line break. toAsciiDoc writes a "\n" in text that way,
// so fromAsciiDoc reads it back as the "\n", where it used to read a space and lose the break.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromAsciiDoc, toAsciiDoc } from './index.js';

const t = (value) => ({ type: 'text', value });
const back = (blocks) => fromAsciiDoc(toAsciiDoc({ type: 'doc', blocks })).doc.blocks;

test('a line break in a paragraph reads back as the line break', () => {
  const blocks = [{ type: 'paragraph', content: [t('first line\nsecond line\nthird')] }];
  assert.equal(toAsciiDoc({ type: 'doc', blocks }), 'first line +\nsecond line +\nthird\n');
  assert.deepEqual(back(blocks), blocks);
});

test('a line break beside a mark and inside one reads back', () => {
  const beside = [{ type: 'paragraph', content: [t('a\n'), { type: 'strong', children: [t('b')] }, t('\nc')] }];
  assert.deepEqual(back(beside), beside);
  const inside = [{ type: 'paragraph', content: [{ type: 'strong', children: [t('a\nb')] }] }];
  assert.deepEqual(back(inside), inside);
});

test('a line break in an admonition paragraph reads back into the callout', () => {
  const out = fromAsciiDoc('NOTE: one +\ntwo\n').doc;
  assert.deepEqual(out.blocks, [{ type: 'callout', tone: 'info', content: [t('one\ntwo')] }]);
  assert.equal(validate(out).ok, true);
});

test('only " +" breaks a line: a plain line joins with a space, a written &#43; stays a plus', () => {
  assert.deepEqual(fromAsciiDoc('a\nb +\nc\n').doc.blocks, [{ type: 'paragraph', content: [t('a b\nc')] }]);
  const plus = [{ type: 'paragraph', content: [t('ends +')] }];
  assert.deepEqual(back(plus), plus);
  assert.deepEqual(fromAsciiDoc('last +\n').doc.blocks, [{ type: 'paragraph', content: [t('last')] }]);
});

test('many broken lines read back in linear time', () => {
  const lines = Array.from({ length: 20000 }, (_, i) => `line ${i}`);
  const src = `${lines.join(' +\n')}\n`;
  const out = underBudget(1000, () => fromAsciiDoc(src));
  assert.deepEqual(out.doc.blocks, [{ type: 'paragraph', content: [t(lines.join('\n'))] }]);
});

test('a line ending in " +" breaks the line in a list item', () => {
  assert.deepEqual(fromAsciiDoc('* one +\ntwo\n').doc.blocks, [{ type: 'list', ordered: false, items: [[t('one\ntwo')]] }]);
  assert.deepEqual(fromAsciiDoc('* one\ntwo\n').doc.blocks, [{ type: 'list', ordered: false, items: [[t('one two')]] }]);
});

test('a line ending in " +" breaks the line in a table cell', () => {
  assert.deepEqual(fromAsciiDoc('|===\n|one +\ntwo\n|===\n').doc.blocks, [{ type: 'table', rows: [[[t('one\ntwo')]]] }]);
  assert.deepEqual(fromAsciiDoc('|===\n|a |b +\nc\n|===\n').doc.blocks, [{ type: 'table', rows: [[[t('a')], [t('b\nc')]]] }]);
});
