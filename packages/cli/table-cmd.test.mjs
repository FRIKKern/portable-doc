// SPDX-License-Identifier: Apache-2.0
// `portable-doc table`: sort, transpose, add-column, remove-column and drop-empty-rows on one table.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-table-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const t = (value) => [{ type: 'text', value }];
const bold = (value) => [{ type: 'strong', children: [{ type: 'text', value }] }];
const right = (value) => ({ content: t(value), align: 'right' });
const DOC = {
  title: 'Chandlery',
  blocks: [
    { id: 'intro', type: 'paragraph', text: 'What the shop sells.' },
    {
      id: 'prices',
      type: 'table',
      cols: [{}, { type: 'num' }, { type: 'text' }],
      head: [t('Item'), t('Price'), t('Stock')],
      rows: [
        [bold('Rope'), t('12'), right('yes')],
        [t('Anchor'), t('140'), right('no')],
        [t('Buoy'), t('9.5'), right('yes')],
        [t('Chain'), t('n/a'), right('no')],
      ],
    },
    { id: 'small', type: 'table', head: [t('A'), t('B'), t('C')], rows: [[t('1'), t('2'), t('3')]] },
    { id: 'gaps', type: 'table', rows: [[t('x'), t('y')], [[], t(' ')], [t('z'), []]] },
  ],
};

let n = 0;
/** Runs `table <a fresh copy of DOC> ...args`; returns { status, stdout, stderr, doc }, doc as the file holds it after. */
async function table(...args) {
  const file = path.join(tmp, `doc-${n++}.json`);
  fs.writeFileSync(file, JSON.stringify(DOC));
  const r = { stdout: '', stderr: '' };
  r.status = await main(['table', file, ...args], { stdout: (x) => void (r.stdout += x), stderr: (x) => void (r.stderr += x), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  r.doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  return r;
}
const block = (doc, id) => doc.blocks.find((b) => b.id === id);

test('sort by a num column with --numeric --desc orders the rows, keeps the head and puts a cell that is no number last', async () => {
  const r = await table('prices', 'sort', 'Price', '--numeric', '--desc', '--write');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /table \/blocks\/1 sorted by column 2\n$/);
  const got = block(r.doc, 'prices');
  assert.deepEqual(got.head, DOC.blocks[1].head);
  assert.deepEqual(got.rows.map((row) => row[1][0].value), ['140', '12', '9.5', 'n/a']);
  assert.deepEqual(got.cols, DOC.blocks[1].cols);
});

test('a bold cell keeps its mark and an aligned cell its align as the rows move', async () => {
  const r = await table('prices', 'sort', '1', '--write');
  assert.equal(r.status, 0, r.stderr);
  const rows = block(r.doc, 'prices').rows;
  assert.deepEqual(rows.map((row) => row[0][0].type === 'strong' ? row[0][0].children[0].value : row[0][0].value), ['Anchor', 'Buoy', 'Chain', 'Rope']);
  assert.deepEqual(rows[3], DOC.blocks[1].rows[0]);
});

test('transpose of a 2x3 table gives 3x2 with the head row as head column', async () => {
  const r = await table('small', 'transpose', '--write');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(block(r.doc, 'small'), { id: 'small', type: 'table', rows: [[t('A'), t('1')], [t('B'), t('2')], [t('C'), t('3')]], headCol: true });
});

test('add-column Notes --after 2 puts an empty column there, its cols entry plain, and the next column keeps its type and align', async () => {
  const r = await table('/blocks/1', 'add-column', 'Notes', '--after', '2', '--write');
  assert.equal(r.status, 0, r.stderr);
  const got = block(r.doc, 'prices');
  assert.deepEqual(got.head, [t('Item'), t('Price'), t('Notes'), t('Stock')]);
  assert.deepEqual(got.rows.map((row) => row[2]), [[], [], [], []]);
  assert.deepEqual(got.rows[0][3], right('yes'));
  assert.deepEqual(got.cols, [{}, { type: 'num' }, {}, { type: 'text' }]);
});

test('remove-column takes its cols entry along, and drop-empty-rows keeps rows with words', async () => {
  const removed = await table('prices', 'remove-column', 'price', '--write');
  assert.equal(removed.status, 0, removed.stderr);
  assert.deepEqual(block(removed.doc, 'prices').cols, [{}, { type: 'text' }]);
  assert.deepEqual(block(removed.doc, 'prices').head, [t('Item'), t('Stock')]);
  const dropped = await table('gaps', 'drop-empty-rows', '--write');
  assert.equal(dropped.status, 0, dropped.stderr);
  assert.deepEqual(block(dropped.doc, 'gaps').rows, [[t('x'), t('y')], [t('z'), []]]);
});

test('an unknown column exits 1 naming the heads, and nothing is written', async () => {
  const r = await table('prices', 'sort', 'Cost', '--write');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no column "Cost"; its columns are "Item", "Price", "Stock"/);
  assert.deepEqual(r.doc, DOC);
  const notTable = await table('intro', 'transpose');
  assert.equal(notTable.status, 1);
  assert.match(notTable.stderr, /is a paragraph block, not a table/);
});
