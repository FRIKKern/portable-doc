// SPDX-License-Identifier: Apache-2.0
// import data.csv reads RFC 4180 into a doc with one table, its first row the head and a column of
// numbers typed num; get --format csv writes a table back out, formula cells guarded.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { MAX_ROWS, parseCsv, readCsv, tableCsv } from './csv-import.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-csv-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const text = (value) => [{ type: 'text', value }];
// A BOM, CRLF, a quoted comma, a doubled quote, a line break in quotes and a column of numbers.
const csv = '﻿Harbour,Note,Boats\r\n"Oslo, inner","Says ""calm""",12\r\nBergen,"Two\r\nlines",-3.5\r\n';

test('import data.csv writes a valid doc: the file name its title, one table, the head row and a num column', async () => {
  const file = path.join(tmp, 'harbours.csv');
  fs.writeFileSync(file, csv);
  const out = path.join(tmp, 'harbours.json');
  const r = await call(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'harbours');
  assert.equal(doc.blocks.length, 1);
  assert.deepEqual(doc.blocks[0], {
    type: 'table',
    head: [text('Harbour'), text('Note'), text('Boats')],
    rows: [
      [text('Oslo, inner'), text('Says "calm"'), text('12')],
      [text('Bergen'), text('Two\nlines'), text('-3.5')],
    ],
    cols: [{ type: 'text' }, { type: 'text' }, { type: 'num' }],
  });
  assert.equal((await call(['validate', out])).status, 0);
});

test('get --format csv gives the same rows back, and the doc as Markdown right-aligns the num column', async () => {
  const out = path.join(tmp, 'harbours.json');
  const r = await call(['get', out, '/blocks/0', '--format', 'csv']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'Harbour,Note,Boats\r\n"Oslo, inner","Says ""calm""",12\r\nBergen,"Two\nlines",-3.5\r\n');
  assert.deepEqual(parseCsv(r.stdout).records.map((x) => x.fields), parseCsv(csv).records.map((x) => x.fields.map((f) => f.replace(/\r\n/g, '\n'))));
  const md = await call(['get', out, '/blocks/0', '--format', 'markdown']);
  assert.match(md.stdout, /\| ---: \|/);
});

test('a text cell starting with = is guarded on the way out; a negative number is not', () => {
  const table = { type: 'table', head: [text('Cell'), text('Sum')], rows: [[text('=HYPERLINK("x")'), text('-4')], [text('@me'), text('7')]] };
  assert.equal(tableCsv(table), 'Cell,Sum\r\n"\'=HYPERLINK(""x"")",-4\r\n\'@me,7\r\n');
});

test('get --format csv on a paragraph is a usage error', async () => {
  const file = path.join(tmp, 'prose.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [{ type: 'paragraph', id: 'p', content: text('Calm water.') }] }));
  const r = await call(['get', file, 'p', '--format', 'csv']);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /table or sheet/);
});

test('a sheet block prints as CSV too', () => {
  const sheet = { type: 'sheet', snapshot: { head: ['Item', 'Cost'], rows: [['Rope', 12], ['Sail', 340.5]] } };
  assert.equal(tableCsv(sheet), 'Item,Cost\r\nRope,12\r\nSail,340.5\r\n');
});

test('a .tsv splits at tabs; ragged rows are padded with one notice; a column with text is not num', () => {
  const { doc, notices } = readCsv('Name\tCount\nA\t1\nB\nC\tmany\n', 'counts.tsv');
  const [table] = doc.blocks;
  assert.deepEqual(table.rows, [[text('A'), text('1')], [text('B'), []], [text('C'), text('many')]]);
  assert.equal(table.cols, undefined);
  assert.deepEqual(notices.map((n) => [n.code, n.line, n.rows]), [['csv_rows_padded', 3, 1]]);
});

test('past the row limit the import stops there with one notice', () => {
  const big = `n\n${Array.from({ length: MAX_ROWS + 5 }, (_, i) => `${i}\n`).join('')}`;
  const { doc, notices } = readCsv(big, 'big.csv');
  assert.equal(doc.blocks[0].rows.length, MAX_ROWS - 1);
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [['csv_rows_left_out', MAX_ROWS + 1]]);
});
