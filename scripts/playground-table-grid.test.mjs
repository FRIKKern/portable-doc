// The playground's table grid: a table block read as rows of cells, and each grid edit (a cell's
// text, a row or column added or removed, the head row, a column's align) done on the block's JSON,
// so every result is a table that validates; a cell with marks is left as it is.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { explainWith, readCodes } from '../packages/mcp/explain-words.js';
import { setBlock } from './playground/block-form.js';
import { addColumn, addRow, gridOf, removeColumn, removeRow, setAlign, setCellText, toggleHead } from './playground/table-grid.js';

const explain = explainWith(readCodes(fs.readFileSync(new URL('../packages/validate/CODES.md', import.meta.url), 'utf8')));
const checkOf = (doc) => {
  const result = validate(doc);
  return result.ok ? [] : explain(result.errors, doc);
};
const t = (value) => [{ type: 'text', value }];
const right = (value) => ({ content: t(value), align: 'right' });
const base = () => ({
  type: 'table',
  id: 'prices',
  head: [t('Item'), t('Price')],
  rows: [
    [t('Tea'), right('3')],
    [t('Cake'), right('5')],
  ],
  cols: [{}, { type: 'num' }],
});
const valid = (block) => {
  assert.equal(block.error, undefined, block.error);
  assert.deepEqual(validate({ title: 'Menu', blocks: [block] }), { ok: true });
  return block;
};

test('the grid reads the head, the rows, the width and each column\'s align', () => {
  const grid = gridOf(base());
  assert.equal(grid.width, 2);
  assert.deepEqual(grid.aligns, ['left', 'right']);
  assert.deepEqual(grid.head, [{ text: 'Item', plain: true }, { text: 'Price', plain: true }]);
  assert.deepEqual(grid.rows[0], [{ text: 'Tea', plain: true }, { text: '3', plain: true }]);
  assert.ok(gridOf({ type: 'table', columns: [{ key: 'a', text: 'A' }], rows: [{ a: 1 }] }).error, 'a records table is left to the JSON');
});

test('setting a plain cell\'s text gives that cell alone, its align kept', () => {
  const want = base();
  want.rows[0][0] = t('Coffee');
  assert.deepEqual(valid(setCellText(base(), 0, 0, 'Coffee')), want);
  const aligned = base();
  aligned.rows[1][1] = right('6');
  assert.deepEqual(valid(setCellText(base(), 1, 1, '6')), aligned);
  const cleared = base();
  cleared.head[0] = [];
  assert.deepEqual(valid(setCellText(base(), -1, 0, '')), cleared);
});

test('adding a row and a column gives empty cells, aligned as their columns, and cols in step', () => {
  const row = base();
  row.rows.splice(1, 0, [[], { content: [], align: 'right' }]);
  assert.deepEqual(valid(addRow(base(), 0)), row);
  const column = base();
  column.head = [t('Item'), [], t('Price')];
  column.rows = [
    [t('Tea'), [], right('3')],
    [t('Cake'), [], right('5')],
  ];
  column.cols = [{}, {}, { type: 'num' }];
  assert.deepEqual(valid(addColumn(base(), 0)), column);
  assert.deepEqual(valid(removeRow(base(), 0)).rows, [[t('Cake'), right('5')]]);
  const spanned = { ...base(), spans: [{ row: 1, col: 0, rowspan: 1, colspan: 2 }] };
  assert.deepEqual(valid(addRow(spanned, -1)).spans, [{ row: 2, col: 0, rowspan: 1, colspan: 2 }]);
});

test('removing a column takes its cells, the align they carry and its cols entry', () => {
  const want = { type: 'table', id: 'prices', head: [t('Item')], rows: [[t('Tea')], [t('Cake')]], cols: [{}] };
  const removed = valid(removeColumn(base(), 1));
  assert.deepEqual(removed, want);
  assert.deepEqual(gridOf(removed).aligns, ['left']);
  assert.ok(removeColumn(removed, 0).error, 'a table keeps one column');
});

test('a column\'s align is set on each of its cells, and left gives back the plain cells', () => {
  const centered = base();
  centered.head[0] = { content: t('Item'), align: 'center' };
  centered.rows[0][0] = { content: t('Tea'), align: 'center' };
  centered.rows[1][0] = { content: t('Cake'), align: 'center' };
  assert.deepEqual(valid(setAlign(base(), 0, 'center')), centered);
  const left = base();
  left.rows[0][1] = t('3');
  left.rows[1][1] = t('5');
  assert.deepEqual(valid(setAlign(base(), 1, 'left')), left);
  assert.ok(setAlign(base(), 0, 'justify').error);
});

test('toggling the head row moves it into the body and back', () => {
  const off = valid(toggleHead(base()));
  assert.deepEqual(off, { type: 'table', id: 'prices', rows: [[t('Item'), t('Price')], ...base().rows], cols: [{}, { type: 'num' }] });
  assert.equal(gridOf(off).head, null);
  assert.deepEqual(valid(toggleHead(off)), base());
});

test('a cell with a bold mark keeps the mark when another cell changes, and is not overwritten as text', () => {
  const bold = [{ type: 'text', value: 'Tea', marks: ['strong'] }];
  const block = base();
  block.rows[0][0] = bold;
  assert.deepEqual(gridOf(block).rows[0][0], { text: 'Tea', plain: false });
  const changed = valid(setCellText(block, 1, 0, 'Pie'));
  assert.deepEqual(changed.rows[0][0], bold);
  assert.deepEqual(changed.rows[1][0], t('Pie'));
  assert.deepEqual(valid(addColumn(block, 1)).rows[0][0], bold);
  assert.ok(setCellText(block, 0, 0, 'Milk').error, 'typing over a marked cell would lose its mark');
});

test('a grid edit goes through the same write-back as a field: the block alone changes, and a refusal leaves the text', () => {
  const doc = { title: 'Menu', blocks: [{ type: 'paragraph', text: 'Today.' }, base()] };
  const text = JSON.stringify(doc, null, 2) + '\n';
  const done = setBlock(text, '/blocks/1', (b) => addRow(b, 1), checkOf, 'the new row');
  assert.equal(done.error, undefined);
  const want = structuredClone(doc);
  want.blocks[1] = addRow(base(), 1);
  assert.equal(done.text, JSON.stringify(want, null, 2) + '\n');
  assert.deepEqual(setBlock(text, '/blocks/1', (b) => removeRow(b, 9), checkOf), { error: 'no such row' });
});
