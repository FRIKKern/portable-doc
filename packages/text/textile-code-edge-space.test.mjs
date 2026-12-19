// toTextile: a space at the edge of inline code is written beside its @ @ (or <code>), as a mark's
// edge spaces are, so a, code " b" and c reads back a b c, not abc.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromTextile } from './textile-import.js';
import { toTextile } from './textile.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const write = (...content) => toTextile({ blocks: [{ type: 'paragraph', content }] });
const read = (s) => fromTextile(s).doc.blocks[0].content;
const text = (value) => ({ type: 'text', value });
const code = (value) => ({ type: 'code', value });

test('a space before inline code stays before it', () => {
  const out = write(t('a'), t(' b', ['code']), t('c'));
  assert.equal(out, 'a [@b@]c\n');
  assert.deepEqual(read(out), [text('a '), code('b'), text('c')]);
});

test('a space after inline code stays after it', () => {
  const out = write(t('a'), t('b ', ['code']), t('c'));
  assert.equal(out, 'a[@b@] c\n');
  assert.deepEqual(read(out), [text('a'), code('b'), text(' c')]);
});

test('a code node with spaces at both edges keeps the words apart', () => {
  const out = write(t('a'), { type: 'code', value: ' b ' }, t('c'));
  assert.equal(out, 'a @b@ c\n');
  assert.deepEqual(read(out), [text('a '), code('b'), text(' c')]);
});

test('code written as <code> for its @ keeps its edge spaces outside too', () => {
  const out = write(t('a'), t(' b@ ', ['code']), t('c'));
  assert.equal(out, 'a <code>b@</code> c\n');
  assert.deepEqual(read(out), [text('a '), code('b@'), text(' c')]);
});

test('bold code with a leading space keeps the space outside both marks', () => {
  const out = write(t('a'), t(' b', ['code', 'bold']), t('c'));
  assert.equal(out, 'a [*[@b@]*]c\n');
  assert.deepEqual(read(out), [text('a '), { type: 'strong', children: [code('b')] }, text('c')]);
});

test('code with no edge space is written as before', () => {
  assert.equal(write(t('a '), t('b', ['code']), t(' c')), 'a @b@ c\n');
  assert.equal(write(t('a'), t('b', ['code']), t('c')), 'a[@b@]c\n');
});
