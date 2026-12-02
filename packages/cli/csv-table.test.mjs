// SPDX-License-Identifier: Apache-2.0
// import data.csv (or .tsv) writes a doc with one table; get --format csv writes a table back out as CSV.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { CSV_LIMITS, readCsv } from './csv-import.js';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-csv-table-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const put = (name, text) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, text);
  return file;
};
const text = (value) => [{ type: 'text', value }];

// A quoted comma, an embedded newline, a doubled quote, a BOM, CRLF and a numeric column.
const ROWS = 'Name,Note,Count\r\n"Pier, north","two\nlines",12\r\nHarbour,"say ""hi""",-3.50\r\n';

test('import data.csv writes a valid doc: the file name as title, one table with the head row and a num column', async () => {
  const out = path.join(tmp, 'tides.json');
  const r = await call(['import', put('tides.csv', `﻿${ROWS}`), '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(validate(doc).ok, true, JSON.stringify(validate(doc)));
  assert.equal(doc.title, 'tides');
  assert.deepEqual(doc.blocks, [
    {
      type: 'table',
      cols: [{}, {}, { type: 'num' }],
      head: [text('Name'), text('Note'), text('Count')],
      rows: [
        [text('Pier, north'), text('two\nlines'), text('12')],
        [text('Harbour'), text('say "hi"'), text('-3.50')],
      ],
    },
  ]);
});

test('get --format csv of that table gives the same rows back', async () => {
  const doc = path.join(tmp, 'back.json');
  assert.equal((await call(['import', put('back.csv', `﻿${ROWS}`), '-o', doc])).status, 0);
  const r = await call(['get', doc, '/blocks/0', '--format', 'csv']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, ROWS);
});

test('a cell starting with = is guarded on the way out; a ragged row is padded with one notice', async () => {
  const doc = path.join(tmp, 'guard.json');
  const r = await call(['import', put('guard.csv', 'A,B\n=SUM(1),x\nlone\n'), '-o', doc]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /guard\.csv:3: csv_rows_padded at \/blocks\/0/);
  assert.equal(r.stderr.split('\n').filter(Boolean).length, 1);
  const got = await call(['get', doc, '/blocks/0', '--format', 'csv']);
  assert.equal(got.status, 0, got.stderr);
  assert.equal(got.stdout, "A,B\r\n'=SUM(1),x\r\nlone,\r\n");
});

test('a .tsv file splits at tabs', () => {
  const { doc, notices } = readCsv('k\tv\na,b\t2\n', 'pairs.tsv');
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks[0].rows, [[text('a,b'), text('2')]]);
  assert.deepEqual(doc.blocks[0].cols, [{}, { type: 'num' }]);
});

test('past the row limit the import stops with one notice', () => {
  const { doc, notices } = readCsv('n\n'.repeat(CSV_LIMITS.rows + 5), 'many.csv');
  assert.equal(doc.blocks[0].rows.length, CSV_LIMITS.rows - 1);
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [['csv_rows_left_out', CSV_LIMITS.rows + 1]]);
});

test('get --format csv on a paragraph is a usage error', async () => {
  const file = put('para.json', JSON.stringify({ blocks: [{ type: 'paragraph', content: text('Tides.') }] }));
  const r = await call(['get', file, '/blocks/0', '--format', 'csv']);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /table or sheet/);
});
