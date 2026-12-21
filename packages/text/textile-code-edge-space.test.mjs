// toTextile: a space at the edge of inline code is written beside its @ @ (or <code>), as a mark's
// edge spaces are, so a, code " b" and c reads back a b c, not abc. The one before it is &#32;, so
// after a stop it opens no block on its line and no attributes in a table cell.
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
  assert.equal(out, 'a&#32;[@b@]c\n');
  assert.deepEqual(read(out), [text('a '), code('b'), text('c')]);
});

test('a space after inline code stays after it', () => {
  const out = write(t('a'), t('b ', ['code']), t('c'));
  assert.equal(out, 'a[@b@] c\n');
  assert.deepEqual(read(out), [text('a'), code('b'), text(' c')]);
});

test('a code node with spaces at both edges keeps the words apart', () => {
  const out = write(t('a'), { type: 'code', value: ' b ' }, t('c'));
  assert.equal(out, 'a&#32;[@b@] c\n');
  assert.deepEqual(read(out), [text('a '), code('b'), text(' c')]);
});

test('code written as <code> for its @ keeps its edge spaces outside too', () => {
  const out = write(t('a'), t(' b@ ', ['code']), t('c'));
  assert.equal(out, 'a&#32;<code>b@</code> c\n');
  assert.deepEqual(read(out), [text('a '), code('b@'), text(' c')]);
});

test('bold code with a leading space keeps the space outside both marks', () => {
  const out = write(t('a'), t(' b', ['code', 'bold']), t('c'));
  assert.equal(out, 'a&#32;[*[@b@]*]c\n');
  assert.deepEqual(read(out), [text('a '), { type: 'strong', children: [code('b')] }, text('c')]);
});

test('code with no edge space is written as before', () => {
  assert.equal(write(t('a '), t('b', ['code']), t(' c')), 'a @b@ c\n');
  assert.equal(write(t('a'), t('b', ['code']), t('c')), 'a[@b@]c\n');
});

const tableCell = (...content) => ({ type: 'table', rows: [{ cells: [{ content }] }] });

test('in a table cell, a stop then code with a leading space keeps the cell whole', () => {
  const out = toTextile({ blocks: [tableCell(t('Total', ['code']), t('.'), t(' b', ['code']))] });
  assert.equal(out, '|[@Total@].&#32;[@b@]|\n');
  assert.deepEqual(fromTextile(out).doc.blocks[0].rows, [[[code('Total'), text('. '), code('b')]]]);
});

test('in a table cell, words ending in a stop then spaced code read back as written', () => {
  for (const [words, before] of [['x.', 'x. '], ['(c).', '(c). '], ['_.', '_. ']]) {
    const out = toTextile({ blocks: [tableCell(t(words), t(' b', ['code']))] });
    assert.deepEqual(fromTextile(out).doc.blocks[0].rows, [[[text(before), code('b')]]], out);
  }
});

test('a later line of a paragraph opening with a block signature then spaced code stays in the paragraph', () => {
  for (const sig of ['h1.', 'h6.', 'p.', 'bq.', 'bc.', 'pre.', 'fn1.', 'p..', 'h2(x).']) {
    const out = write(t(`intro\n${sig}`), t(' b', ['code']));
    const blocks = fromTextile(out).doc.blocks;
    assert.equal(blocks.length, 1, out);
    assert.equal(blocks[0].type, 'paragraph', out);
    assert.deepEqual(blocks[0].content.at(-1), code('b'), out);
  }
});

test('a later line ending in a list sign or stop then spaced code stays in the paragraph', () => {
  for (const lead of ['*', '#', '**', '-', '.']) {
    const out = write(t(`intro\n${lead}`), t(' b', ['code']));
    const blocks = fromTextile(out).doc.blocks;
    assert.equal(blocks.length, 1, out);
    assert.deepEqual(blocks[0].content, [text(`intro\n${lead} `), code('b')], out);
  }
});
