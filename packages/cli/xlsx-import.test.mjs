import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readXlsx } from './xlsx-import.js';
import { ENTRY_CAP_MB, zip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-xlsx-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const text = (value) => [{ type: 'text', value }];
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const workbook = `<?xml version="1.0"?><workbook ${NS}><sheets><sheet name="First" sheetId="1" r:id="rId1"/><sheet name="Second" sheetId="2" r:id="rId2"/></sheets></workbook>`;
const rels = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>';
// Style 1 is a built-in date (14), style 2 the plain number format 0.0.
const styles = `<?xml version="1.0"?><styleSheet ${NS}><numFmts count="1"><numFmt numFmtId="164" formatCode="0.0"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/><xf numFmtId="164"/></cellXfs></styleSheet>`;
const strings = `<?xml version="1.0"?><sst ${NS}><si><t>Site</t></si><si><t>Size</t></si><si><t>Seen</t></si><si><t>Total</t></si><si><t>Reef &amp; rock</t></si><si><r><t>Kelp</t></r><r><t xml:space="preserve"> bed</t></r><rPh><t>aside</t></rPh></si></sst>`;
const sheet = (rows, tail = '') => `<?xml version="1.0"?><worksheet ${NS}><sheetData>${rows}</sheetData>${tail}</worksheet>`;
// C2:C3 merged, so the date fills C3 too; D2's formula is never evaluated, its stale cached 7 is the value.
const first = sheet(
  '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row>' +
    '<row r="2"><c r="A2" t="s"><v>4</v></c><c r="B2" s="2"><v>12.5</v></c><c r="C2" s="1"><v>46358</v></c><c r="D2"><f>B2*100</f><v>7</v></c></row>' +
    '<row r="3"><c r="A3" t="s"><v>5</v></c><c r="B3"><v>3</v></c><c r="C3" s="1"/><c r="D3" t="b"><v>1</v></c></row>',
  '<mergeCells count="1"><mergeCell ref="C2:C3"/></mergeCells>',
);
const second = sheet('<row><c t="inlineStr"><is><t>Only</t></is></c></row><row><c><v>1</v></c></row>');
const book = (parts = {}) =>
  zip(Object.entries({ 'xl/workbook.xml': workbook, 'xl/_rels/workbook.xml.rels': rels, 'xl/styles.xml': styles, 'xl/sharedStrings.xml': strings, 'xl/worksheets/sheet1.xml': first, 'xl/worksheets/sheet2.xml': second, ...parts }).map(([name, data]) => ({ name, data })));
const file = path.join(tmp, 'book.xlsx');
fs.writeFileSync(file, book());

test('import book.xlsx -o: the first sheet as a valid table, a head row, a num column, the date, the cached value and the merged cell spread', () => {
  const out = path.join(tmp, 'book.json');
  const r = run(['import', file, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).notices.map((n) => n.code), ['xlsx_merged_spread']);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'book: First');
  assert.deepEqual(doc.blocks, [
    {
      type: 'table',
      head: ['Site', 'Size', 'Seen', 'Total'].map(text),
      rows: [
        ['Reef & rock', '12.5', '2026-12-02', '7'].map(text),
        ['Kelp bed', '3', '2026-12-02', 'TRUE'].map(text),
      ],
      cols: [{ type: 'text' }, { type: 'num' }, { type: 'text' }, { type: 'text' }],
    },
  ]);
  assert.equal(run(['validate', out]).status, 0);
});

test('--sheet Second takes the other sheet, --no-head makes its first row a row, --all-sheets gives both under h2s', () => {
  const two = readXlsx(fs.readFileSync(file), { stem: 'book', sheet: 'Second' }).doc;
  assert.deepEqual(two, { title: 'book: Second', blocks: [{ type: 'table', head: [text('Only')], rows: [[text('1')]], cols: [{ type: 'num' }] }] });
  assert.deepEqual(readXlsx(fs.readFileSync(file), { sheet: 'Second', head: false }).doc.blocks, [{ type: 'table', rows: [[text('Only')], [text('1')]] }]);
  const r = run(['import', file, '--sheet', 'Second']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), two);
  const all = readXlsx(fs.readFileSync(file), { all: true }).doc;
  assert.equal(all.title, 'book');
  assert.deepEqual(all.blocks.map((b) => (b.type === 'heading' ? b.content[0].value : b.type)), ['First', 'table', 'Second', 'table']);
});

test('an unknown --sheet is a usage error naming the sheets; --sheet on anything but a workbook is one too', () => {
  const r = run(['import', file, '--sheet', 'Third']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no sheet named Third; the workbook's sheets: First, Second/);
  fs.writeFileSync(path.join(tmp, 'a.md'), '# A\n');
  assert.equal(run(['import', path.join(tmp, 'a.md'), '--sheet', 'First']).status, 2);
});

test('a zip bomb is refused by the zip reader\'s cap', () => {
  const bomb = book({ 'xl/worksheets/sheet1.xml': Buffer.alloc((ENTRY_CAP_MB + 1) * 1024 * 1024, 0x20) });
  const got = underBudget(1000, () => readXlsx(bomb));
  assert.match(got.error, /inflates past/);
});

test('a sheet of a million empty cells is cut by the work meter within 1 s', () => {
  const empty = book({ 'xl/worksheets/sheet1.xml': sheet(`<row>${'<c/>'.repeat(1000)}</row>`.repeat(1000)) });
  const got = underBudget(1000, () => readXlsx(empty));
  assert.deepEqual(got.notices.map((n) => n.code), ['import_work_spent']);
  assert.deepEqual(got.doc.blocks[0].rows, []);
});

test('a shared-strings table of huge strings is cut by the work meter within 1 s', () => {
  const huge = `<?xml version="1.0"?><sst ${NS}>${`<si><t>${'x'.repeat(2 * 1024 * 1024)}</t></si>`.repeat(10)}</sst>`;
  const got = underBudget(1000, () => readXlsx(book({ 'xl/sharedStrings.xml': huge })));
  assert.deepEqual(got.notices.map((n) => n.code), ['import_work_spent']);
});
