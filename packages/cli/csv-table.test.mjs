// SPDX-License-Identifier: Apache-2.0
// import reads a CSV or TSV file as a doc with one table; get --format csv writes a table back out.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { CSV_LIMITS, parseCsv, readCsv } from './csv-import.js';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-csv-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const text = (v) => [{ type: 'text', value: v }];
const CSV = '﻿City,Note,Tonnes\r\n"Bergen, Vestland","two\r\nlines",12.50\r\nOslo,"say ""hi""",-3\r\nTromsø,,7\r\n';

test('a CSV with a quoted comma, an embedded newline, a BOM and a numeric column imports as a valid doc', async () => {
  const file = path.join(tmp, 'harbours.csv');
  const out = path.join(tmp, 'harbours.json');
  fs.writeFileSync(file, CSV);
  const r = await call(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'harbours');
  assert.equal(doc.blocks.length, 1);
  const [table] = doc.blocks;
  assert.equal(table.type, 'table');
  assert.deepEqual(table.head, [text('City'), text('Note'), text('Tonnes')]);
  assert.deepEqual(table.columns, [{ type: 'text' }, { type: 'text' }, { type: 'num' }]);
  assert.deepEqual(table.rows, [
    [text('Bergen, Vestland'), text('two\r\nlines'), text('12.50')],
    [text('Oslo'), text('say "hi"'), text('-3')],
    [text('Tromsø'), [], text('7')],
  ]);
  const v = await call(['validate', out]);
  assert.equal(v.status, 0, v.stdout + v.stderr);
});

test('get --format csv of that table gives the same rows back', async () => {
  const out = path.join(tmp, 'harbours.json');
  const r = await call(['get', out, '/blocks/0', '--format', 'csv']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(parseCsv(r.stdout).records.map((x) => x.cells), parseCsv(CSV).records.map((x) => x.cells));
  assert.match(r.stdout, /^City,Note,Tonnes\r\n"Bergen, Vestland"/);
  assert.match(r.stdout, /,-3\r\n/, 'a number is written bare, not guarded');
});

test('a cell starting with = is guarded on the way out', async () => {
  const file = path.join(tmp, 'formula.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [{ type: 'table', id: 't', head: [text('Cell')], rows: [[text('=HYPERLINK("x")')], [text('@sum')]] }] }));
  const r = await call(['get', file, 't', '--format', 'csv']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'Cell\r\n"\'=HYPERLINK(""x"")"\r\n\'@sum\r\n');
});

test('get --format csv on a paragraph is a usage error', async () => {
  const file = path.join(tmp, 'para.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [{ type: 'paragraph', id: 'p', text: 'Tides.' }] }));
  const r = await call(['get', file, 'p', '--format', 'csv']);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /table or sheet/);
});

test('a TSV with ragged rows is padded with one notice, and a column with text in it is not num', () => {
  const { doc, notices } = readCsv('a\tb\tc\n1\t2\n3\n4\tx\t5\n', 'dir/sizes.tsv');
  assert.equal(doc.title, 'sizes');
  const [table] = doc.blocks;
  assert.deepEqual(table.rows.map((r) => r.length), [3, 3, 3]);
  assert.deepEqual(table.columns, [{ type: 'num' }, { type: 'text' }, { type: 'num' }]);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].code, 'csv_rows_padded');
  assert.equal(notices[0].line, 2);
});

test('past the row limit the import stops with one notice', () => {
  const rows = Array.from({ length: CSV_LIMITS.rows + 5 }, (_, i) => `r${i}`);
  const { doc, notices } = readCsv(`head\n${rows.join('\n')}\n`, 'big.csv');
  assert.equal(doc.blocks[0].rows.length, CSV_LIMITS.rows);
  assert.deepEqual(notices.map((n) => n.code), ['csv_rows_cut']);
  assert.equal(notices[0].line, CSV_LIMITS.rows + 2);
});
