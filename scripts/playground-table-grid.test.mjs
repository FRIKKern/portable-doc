// The playground's table grid: a table block read as a grid, and each grid edit (a cell's text, a row
// or column added or removed, a column's align, the head row) as the table's next JSON, which
// validates; a cell with a bold mark keeps it when another cell changes, and setBlock writes a grid
// edit back as that block alone, the way the Fields pane writes a field.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { setBlock } from './playground/block-form.js';
import { HEAD, addColumn, addRow, gridOf, removeColumn, removeRow, setAlign, setCell, setHeadRow } from './playground/table-grid.js';

const t = (value) => ({ type: 'text', value });
const golden = JSON.parse(fs.readFileSync(new URL('../goldens/blocks/table.golden.json', import.meta.url), 'utf8')).input;
const table = () => structuredClone(golden);
const valid = (block) => {
  assert.notEqual(block, null);
  assert.deepEqual(validate({ blocks: [block] }), { ok: true });
  return block;
};
// A typed, aligned table: cols gives each column's type, the Cost column is right-aligned on its cells.
const priced = () => ({
  type: 'table',
  cols: [{ type: 'text' }, { type: 'num' }],
  head: [[t('Item')], { content: [t('Cost')], align: 'right' }],
  rows: [[[t('pen')], { content: [t('2')], align: 'right' }]],
});

test('the golden table reads as a 2 by 2 grid under a head row, every cell plain, every column left', () => {
  const grid = gridOf(table());
  assert.deepEqual(grid.head, [{ text: 'Surface', plain: true }, { text: 'Renderer', plain: true }]);
  assert.deepEqual(grid.rows.map((r) => r.map((c) => c.text)), [['Phoenix', 'Elixir'], ['Next', 'React']]);
  assert.equal(grid.width, 2);
  assert.deepEqual(grid.align, ['left', 'left']);
  assert.deepEqual(gridOf(priced()).align, ['left', 'right']);
  assert.equal(gridOf({ type: 'table', columns: [{ key: 'a' }], rows: [{ a: 1 }] }), null, 'keyed rows stay in the JSON');
  assert.equal(gridOf({ type: 'paragraph', text: 'x' }), null);
});

test('setting a plain cell gives the table with that cell alone changed', () => {
  const want = table();
  want.rows[1][0] = [t('Remix')];
  assert.deepEqual(valid(setCell(table(), 1, 0, 'Remix')), want);
  const cleared = table();
  cleared.head[1] = [];
  assert.deepEqual(valid(setCell(table(), HEAD, 1, '')), cleared, 'an emptied cell holds no text node');
  assert.deepEqual(valid(setCell(priced(), 0, 1, '3')).rows[0][1], { content: [t('3')], align: 'right' }, 'an aligned cell keeps its align');
});

test('adding a row and a column gives empty cells in their place; a new row takes its columns\' align', () => {
  const row = table();
  row.rows.splice(1, 0, [[], []]);
  assert.deepEqual(valid(addRow(table(), 1)), row);
  const column = table();
  column.head.splice(1, 0, []);
  for (const r of column.rows) r.splice(1, 0, []);
  assert.deepEqual(valid(addColumn(table(), 1)), column);
  assert.equal(gridOf(column).width, 3);
  assert.deepEqual(valid(addRow(priced(), 1)).rows[1], [[], { content: [], align: 'right' }]);
  assert.deepEqual(valid(addColumn(priced(), 1)).cols, [{ type: 'text' }, {}, { type: 'num' }], 'cols moves with its columns');
  const fewer = table();
  fewer.rows.splice(0, 1);
  assert.deepEqual(valid(removeRow(table(), 0)), fewer);
});

test('removing a column takes its cells, its cols entry and its align; the last column stays', () => {
  const left = valid(removeColumn(priced(), 1));
  assert.deepEqual(left, { type: 'table', cols: [{ type: 'text' }], head: [[t('Item')]], rows: [[[t('pen')]]] });
  assert.deepEqual(gridOf(left).align, ['left']);
  assert.equal(removeColumn(left, 0), null);
});

test('a column\'s align is set on each of its cells, and left drops it', () => {
  const centered = valid(setAlign(priced(), 0, 'center'));
  assert.deepEqual(centered.head[0], { content: [t('Item')], align: 'center' });
  assert.deepEqual(centered.rows[0][0], { content: [t('pen')], align: 'center' });
  const plain = valid(setAlign(priced(), 1, 'left'));
  assert.deepEqual(plain.head[1], [t('Cost')]);
  assert.deepEqual(plain.rows[0][1], [t('2')]);
  assert.deepEqual(gridOf(plain).align, ['left', 'left']);
});

test('toggling the head row off moves it down to the first row, and on moves it back', () => {
  const off = valid(setHeadRow(table(), false));
  assert.deepEqual(off, { type: 'table', rows: [golden.head, ...golden.rows] });
  assert.equal(gridOf(off).head, null);
  assert.deepEqual(valid(setHeadRow(off, true)), golden);
  assert.deepEqual(valid(setHeadRow({ type: 'table' }, true)), { type: 'table', head: [[]], rows: [] });
});

test('a cell with a bold mark shows its text, is not typed over, and keeps the mark when another cell changes', () => {
  const bold = { type: 'text', value: 'Big', marks: [{ type: 'bold' }] };
  const marked = { type: 'table', rows: [[[bold], [t('x')]]] };
  assert.deepEqual(gridOf(marked).rows[0][0], { text: 'Big', plain: false });
  assert.equal(setCell(marked, 0, 0, 'Small'), null);
  assert.deepEqual(valid(setCell(marked, 0, 1, 'y')), { type: 'table', rows: [[[bold], [t('y')]]] });
  assert.deepEqual(valid(addColumn(marked, 0)).rows[0][1], [bold]);
});

test('setBlock writes a grid edit back as that block alone, at the text\'s indent', () => {
  const doc = { title: 'Grid', blocks: [{ type: 'paragraph', text: 'Before' }, table()] };
  const text = `${JSON.stringify(doc, null, 2)}\n`;
  const done = setBlock(text, '/blocks/1', (b) => setCell(b, 0, 1, 'Erlang'));
  const want = structuredClone(doc);
  want.blocks[1].rows[0][1] = [t('Erlang')];
  assert.equal(done.text, `${JSON.stringify(want, null, 2)}\n`);
  assert.match(setBlock(text, '/blocks/1', (b) => setCell(b, 9, 0, 'x'), () => [], 'the cell').error, /^the cell cannot be made here$/);
});
