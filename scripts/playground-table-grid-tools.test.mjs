// The table grid's Sort, Transpose and Drop empty rows: each gives the table `portable-doc table`
// gives for the same edit, keeps marks, aligns and cols, goes through the field write-back as one
// change that Undo takes back, and a table these edits cannot read is refused with the reason.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from '../packages/cli/index.js';
import { setBlock } from './playground/block-form.js';
import { dropEmptyRows, nextSort, sortRows, transpose } from './playground/table-grid.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'playground-table-tools-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const t = (value) => [{ type: 'text', value }];
const bold = (value) => [{ type: 'strong', children: [{ type: 'text', value }] }];
const right = (value) => ({ content: t(value), align: 'right' });
const table = () => ({
  type: 'table',
  id: 'prices',
  cols: [{}, { type: 'num' }],
  head: [t('Item'), t('Price')],
  rows: [
    [bold('Rope'), right('12')],
    [t('Anchor'), right('140')],
    [t('Buoy'), right('9.5')],
    [t('Chain'), right('n/a')],
  ],
});
const docOf = (block) => ({ title: 'Chandlery', blocks: [{ type: 'paragraph', text: 'What the shop sells.' }, block] });

let n = 0;
/** The table block `portable-doc table <doc> prices ...args` writes. */
async function cli(block, ...args) {
  const file = path.join(tmp, `doc-${n++}.json`);
  fs.writeFileSync(file, JSON.stringify(docOf(block)));
  let err = '';
  const status = await main(['table', file, 'prices', ...args, '--write'], { stdout: () => {}, stderr: (x) => void (err += x), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  assert.equal(status, 0, err);
  return JSON.parse(fs.readFileSync(file, 'utf8')).blocks[1];
}
const valid = (block) => {
  assert.equal(block.error, undefined, block.error);
  assert.deepEqual(validate(docOf(block)), { ok: true });
  return block;
};

test('sorting by a num column descending gives the rows table sort --numeric --desc gives, the bold cell keeping its mark', async () => {
  const sorted = valid(sortRows(table(), 1, true));
  assert.deepEqual(sorted, await cli(table(), 'sort', 'Price', '--numeric', '--desc'));
  assert.deepEqual(sorted.rows.map((r) => r[0][0].value ?? r[0][0].children[0].value), ['Anchor', 'Rope', 'Buoy', 'Chain']);
  assert.deepEqual(sorted.rows[1][0], bold('Rope'));
  assert.deepEqual(sorted.head, table().head);
  assert.deepEqual(sorted.cols, table().cols);
  assert.deepEqual(valid(sortRows(table(), 0)), await cli(table(), 'sort', '1'), 'a text column sorts by its text');
});

test('a sort button sorts ascending, then descending on a second click, and ascending again on a new column', () => {
  const first = nextSort(null, 1);
  assert.deepEqual(first, { c: 1, desc: false });
  assert.deepEqual(nextSort(first, 1), { c: 1, desc: true });
  assert.deepEqual(nextSort({ c: 1, desc: true }, 0), { c: 0, desc: false });
});

test('transpose and drop empty rows give what table transpose and table drop-empty-rows give', async () => {
  const flipped = valid(transpose(table()));
  assert.deepEqual(flipped, await cli(table(), 'transpose'));
  assert.equal(flipped.headCol, true);
  assert.deepEqual(flipped.rows[0][1], bold('Rope'));
  const gaps = { ...table(), rows: [...table().rows.slice(0, 2), [[], t(' ')], table().rows[2]] };
  const dropped = valid(dropEmptyRows(gaps));
  assert.deepEqual(dropped, await cli(gaps, 'drop-empty-rows'));
  assert.equal(dropped.rows.length, 3);
});

test('each edit is one change through the field write-back, and undoing it gives the table back', () => {
  const text = JSON.stringify(docOf(table()), null, 2) + '\n';
  for (const change of [(b) => sortRows(b, 1, true), transpose, dropEmptyRows]) {
    const done = setBlock(text, '/blocks/1', change, () => [], 'the edit');
    assert.equal(done.error, undefined, done.error);
    // The browser's own edit puts `replacement` over start..end; Undo puts the old text back over it.
    const undone = done.text.slice(0, done.start) + text.slice(done.start, done.end) + done.text.slice(done.start + done.replacement.length);
    assert.equal(undone, text);
  }
});

test('a table these edits cannot read is refused with the reason, worded for the playground', () => {
  const strings = { type: 'table', rows: [['a', 'b'], ['c', 'd']] };
  assert.match(transpose(strings).error, /not a grid these edits read.*; edit it in the JSON$/);
  assert.match(sortRows({ ...table(), spans: [{ row: 0, col: 0, rowspan: 2 }] }, 0).error, /merged cells/);
  assert.match(dropEmptyRows({ type: 'table', rows: [[[]]] }).error, /every body row is empty/);
  assert.ok(sortRows({ type: 'table', columns: [{ key: 'a' }], rows: [{ a: 1 }] }, 0).error, 'a records table is left to the JSON');
});
