// The playground's table grid: each grid edit (a cell's text, a row, a column, the head row, a
// column's align) gives a table block that validates, as the expected JSON; a cell with marks keeps
// them when another cell changes, and the edit goes through setBlock like the Fields form's.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { setBlock } from './playground/block-form.js';
import { addColumn, addRow, cellOf, gridOf, removeColumn, removeRow, setAlign, setCell, setHeadRow } from './playground/table-grid.js';

const t = (value) => [{ type: 'text', value }];
const bold = [{ type: 'strong', children: t('Tide') }];
const table = () => ({
  type: 'table',
  id: 'tides',
  head: [t('Port'), { content: t('High'), align: 'right' }, t('Low')],
  rows: [
    [t('Bergen'), { content: t('1.4'), align: 'right' }, bold],
    [t('Oslo'), { content: t('0.3'), align: 'right' }, t('0.1')],
  ],
  cols: [{}, { type: 'num' }, {}],
});
const valid = (block) => {
  assert.deepEqual(validate({ blocks: [block] }), { ok: true });
  return block;
};

test('the grid reads each cell as its text, the head row and each column align', () => {
  const grid = gridOf(table());
  assert.equal(grid.width, 3);
  assert.deepEqual(grid.head.map((c) => c.text), ['Port', 'High', 'Low']);
  assert.deepEqual(grid.align, ['left', 'right', 'left']);
  assert.deepEqual(grid.rows[0][2], { text: 'Tide', plain: false }, 'a bold cell shows its text and is not typed in');
  assert.deepEqual(cellOf('plain words'), { text: 'plain words', plain: true });
  assert.match(gridOf({ ...table(), spans: [{ row: 0, col: 0, colspan: 2 }] }).why, /merged/);
  assert.match(gridOf({ ...table(), rows: [[t('a')]] }).why, /lengths/);
});

test('setting a plain cell writes its text and keeps its align; the bold cell keeps its mark', () => {
  const want = table();
  want.rows[1][0] = t('Tromsø');
  want.rows[1][1] = { content: t('2.6'), align: 'right' };
  const got = valid(setCell(setCell(table(), 1, 0, 'Tromsø'), 1, 1, '2.6'));
  assert.deepEqual(got, want);
  assert.deepEqual(got.rows[0][2], bold);
  assert.deepEqual(setCell(table(), 0, 2, 'flat'), table(), 'a cell with marks is never rewritten from its text');
  assert.deepEqual(valid(setCell(table(), -1, 0, '')).head[0], [], 'an emptied cell is an empty inline list');
});

test('adding a row and a column gives empty cells, the column align and a cols entry kept in step', () => {
  const rowed = valid(addRow(table(), 0));
  assert.deepEqual(rowed.rows[1], [[], { content: [], align: 'right' }, []]);
  assert.equal(rowed.rows.length, 3);
  const want = table();
  want.head.splice(1, 0, []);
  for (const row of want.rows) row.splice(1, 0, []);
  want.cols.splice(1, 0, {});
  assert.deepEqual(valid(addColumn(table(), 0)), want);
  assert.deepEqual(valid(removeRow(table(), 0)).rows, [table().rows[1]]);
});

test('removing a column takes its cells, their align and its cols entry', () => {
  assert.deepEqual(valid(removeColumn(table(), 1)), {
    type: 'table',
    id: 'tides',
    head: [t('Port'), t('Low')],
    rows: [
      [t('Bergen'), bold],
      [t('Oslo'), t('0.1')],
    ],
    cols: [{}, {}],
  });
});

test('the head row toggles off into the first body row and back; align left drops the cell maps', () => {
  const off = valid(setHeadRow(table(), false));
  assert.equal(Object.hasOwn(off, 'head'), false);
  assert.deepEqual(off.rows, [table().head, ...table().rows]);
  assert.deepEqual(valid(setHeadRow(off, true)), table());
  const left = valid(setAlign(table(), 1, 'left'));
  assert.deepEqual(left.head[1], t('High'));
  assert.deepEqual(left.rows.map((r) => r[1]), [t('1.4'), t('0.3')]);
  assert.deepEqual(valid(setAlign(table(), 2, 'center')).rows[0][2], { content: bold, align: 'center' });
  assert.deepEqual(gridOf(setAlign(table(), 2, 'center')).align, ['left', 'right', 'center']);
});

test('a grid edit goes through setBlock: only the table changes in the JSON text', () => {
  const doc = { title: 'Tides', blocks: [{ type: 'paragraph', text: 'Before.' }, table()] };
  const text = `${JSON.stringify(doc, null, 2)}\n`;
  const done = setBlock(text, '/blocks/1', (b) => addRow(setCell(b, 1, 0, 'Bodø'), 1), () => [], 'the new row');
  assert.equal(done.error, undefined);
  const want = structuredClone(doc);
  want.blocks[1] = addRow(setCell(table(), 1, 0, 'Bodø'), 1);
  assert.equal(done.text, `${JSON.stringify(want, null, 2)}\n`);
  assert.equal(done.text.slice(0, done.start), text.slice(0, done.start));
});
