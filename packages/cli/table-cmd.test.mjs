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
const BOLD = [{ type: 'strong', children: [{ type: 'text', value: 'Kelp' }] }];
const PRICES = {
  title: 'Prices',
  blocks: [
    { id: 'top', type: 'heading', level: 1, text: 'Prices' },
    {
      id: 'prices',
      type: 'table',
      head: [t('Item'), t('Price')],
      rows: [
        [t('Rope'), t('12')],
        [BOLD, t('3.5')],
        [t('Anchor'), t('120')],
        [t('Buoy'), t('40')],
      ],
      cols: [{ type: 'text' }, { type: 'num', align: 'right' }],
    },
  ],
};

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (x) => void (r.stdout += x), stderr: (x) => void (r.stderr += x), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['table', ...args], io);
  return r;
}

function put(name, doc) {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, JSON.stringify(doc));
  return file;
}

const tableOf = (r) => JSON.parse(r.stdout).blocks[1];
const texts = (row) => row.map((c) => c.map((n) => n.value ?? n.children[0].value).join(''));

test('sort by a num column with --numeric --desc orders the rows, the head kept and the bold cell keeping its mark', async () => {
  const r = await call([put('a.json', PRICES), 'prices', 'sort', 'Price', '--numeric', '--desc']);
  assert.equal(r.status, 0, r.stderr);
  const table = tableOf(r);
  assert.deepEqual(texts(table.head), ['Item', 'Price']);
  assert.deepEqual(table.rows.map((row) => texts(row)[1]), ['120', '40', '12', '3.5']);
  assert.deepEqual(table.rows[3][0], BOLD);
  assert.deepEqual(table.cols, PRICES.blocks[1].cols);
});

test('sort without --numeric compares the plain text, and a column may be named by its number', async () => {
  const r = await call([put('b.json', PRICES), '/blocks/1', 'sort', '2']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(tableOf(r).rows.map((row) => texts(row)[1]), ['12', '120', '3.5', '40']);
});

test('transpose of a 2x3 table gives 3x2, the head row as the head column', async () => {
  const doc = { blocks: [{ type: 'paragraph', text: 'Tides.' }, { id: 'tides', type: 'table', head: [t('Day'), t('High')], rows: [[t('Mon'), t('06:10')], [t('Tue'), t('06:55')]] }] };
  const r = await call([put('c.json', doc), 'tides', 'transpose']);
  assert.equal(r.status, 0, r.stderr);
  const table = tableOf(r);
  assert.equal(table.head, undefined);
  assert.equal(table.headCol, true);
  assert.deepEqual(table.rows.map(texts), [['Day', 'Mon', 'Tue'], ['High', '06:10', '06:55']]);
});

test('add-column Notes --after 2 puts an empty column after the second, with its align, and --write writes it', async () => {
  const file = put('d.json', PRICES);
  const r = await call([file, 'prices', 'add-column', 'Notes', '--after', '2', '--write']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /added a column to table \/blocks\/1: Notes/);
  const table = JSON.parse(fs.readFileSync(file, 'utf8')).blocks[1];
  assert.deepEqual(texts(table.head), ['Item', 'Price', 'Notes']);
  assert.ok(table.rows.every((row) => row.length === 3 && row[2].length === 0));
  assert.deepEqual(table.cols[2], { type: 'text', align: 'right' });
});

test('remove-column drops the column and its cols entry; drop-empty-rows drops rows with no words', async () => {
  const removed = await call([put('e.json', PRICES), 'prices', 'remove-column', 'item']);
  assert.equal(removed.status, 0, removed.stderr);
  assert.deepEqual(texts(tableOf(removed).head), ['Price']);
  assert.deepEqual(tableOf(removed).cols, [{ type: 'num', align: 'right' }]);
  const gappy = structuredClone(PRICES);
  gappy.blocks[1].rows.splice(1, 0, [[], t(' ')]);
  const dropped = await call([put('f.json', gappy), 'prices', 'drop-empty-rows']);
  assert.equal(dropped.status, 0, dropped.stderr);
  assert.equal(tableOf(dropped).rows.length, 4);
});

test('an unknown column exits 1 naming the heads, and a block that is no table exits 1, the file left as it was', async () => {
  const file = put('g.json', PRICES);
  const before = fs.readFileSync(file, 'utf8');
  const r = await call([file, 'prices', 'sort', 'Cost', '--write']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no column "?Cost"?.*the heads are "?Item"?, "?Price"?/);
  const notTable = await call([file, 'top', 'transpose', '--write']);
  assert.equal(notTable.status, 1);
  assert.match(notTable.stderr, /not a table/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('a flag for another action is a usage error', async () => {
  const r = await call([put('h.json', PRICES), 'prices', 'transpose', '--desc']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--desc and --numeric go with sort/);
});
