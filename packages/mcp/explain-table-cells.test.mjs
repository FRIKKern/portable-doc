// explain names a table cell by row and cell, counted from 1, so a person finds it in the rendered table.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explain } from './explain.js';

const table = {
  type: 'table',
  id: 'prices',
  head: ['Item', 'Price'],
  rows: [
    { cells: ['Tea', '3', 'x', 'y'] },
    ['Coffee', '4', 'z', [{ type: 'bannr' }]],
  ],
};
const doc = { blocks: [table, { type: 'list', items: [['a'], ['b', 'c', 'd', 'e']] }] };
const where = (path, given = doc) => explain([{ code: 'unknown_block_type', path }], given)[0].where;

test('a cell inside a row of plain cells is row 2, cell 4', () => {
  assert.equal(where('/blocks/0/rows/1/3/0/type'), 'block 1 (table, id "prices") › row 2, cell 4 › item 1 (bannr) › field "type"');
  assert.equal(where('/blocks/0/rows/1/3'), 'block 1 (table, id "prices") › row 2, cell 4');
});

test('a head cell is header cell 1', () => {
  assert.equal(where('/blocks/0/head/0'), 'block 1 (table, id "prices") › header cell 1');
});

test('a cells-map row reaches its cell through cells', () => {
  assert.equal(where('/blocks/0/rows/0/cells/2'), 'block 1 (table, id "prices") › row 1, cell 3');
});

test('a row alone is row n, and the rows field alone reads as before', () => {
  assert.equal(where('/blocks/0/rows/1'), 'block 1 (table, id "prices") › row 2');
  assert.equal(where('/blocks/0/rows'), 'block 1 (table, id "prices") › field "rows"');
});

test('a list item path, and rows on a block that is not a table, read as before', () => {
  assert.equal(where('/blocks/1/items/1/3'), 'block 2 (list) › field "items" › item 2 › item 4');
  const notTable = { blocks: [{ type: 'list', rows: [['a', 'b']] }] };
  assert.equal(where('/blocks/0/rows/0/1', notTable), 'block 1 (list) › field "rows" › item 1 › item 2');
});
