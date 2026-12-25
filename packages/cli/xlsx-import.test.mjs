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
  assert.deepEqual(JSON.parse(r.stdout).notices.map((n) => n.code), ['xlsx_merged_spread', 'xlsx_sheets_left_out']);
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
  assert.deepEqual(got.notices.map((n) => n.code), ['import_work_spent', 'xlsx_sheets_left_out']);
  assert.deepEqual(got.doc.blocks[0].rows, []);
});

test('a shared-strings table of huge strings is cut by the work meter within 1 s', () => {
  const huge = `<?xml version="1.0"?><sst ${NS}>${`<si><t>${'x'.repeat(2 * 1024 * 1024)}</t></si>`.repeat(10)}</sst>`;
  const got = underBudget(1000, () => readXlsx(book({ 'xl/sharedStrings.xml': huge })));
  assert.deepEqual(got.notices.map((n) => n.code), ['import_work_spent', 'xlsx_sheets_left_out']);
});

const sheetsLeft = (got) => got.notices.filter((n) => n.code === 'xlsx_sheets_left_out');
const named = (...names) => `<?xml version="1.0"?><workbook ${NS}><sheets>${names.map((name, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`;

test('the sheets that do not come in are named in one notice; --sheet, --all-sheets and a book of one sheet give none', () => {
  const left = { code: 'xlsx_sheets_left_out', path: '/blocks', count: 1, fix: '1 sheet left out: "Second"; portable-doc import --sheet <name> brings one in, --all-sheets every one' };
  assert.deepEqual(sheetsLeft(readXlsx(book())), [left]);
  const r = run(['import', file]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stderr.includes(`xlsx_sheets_left_out at /blocks: ${left.fix}\n`), r.stderr);
  assert.deepEqual(sheetsLeft(readXlsx(book(), { sheet: 'First' })), []);
  assert.deepEqual(sheetsLeft(readXlsx(book(), { all: true })), []);
  assert.deepEqual(readXlsx(book({ 'xl/workbook.xml': named('First') })).notices.map((n) => n.code), ['xlsx_merged_spread']);
});

test('a sheet with no part, a chart sheet and the sheets after the work budget ran out are named too', () => {
  const three = { 'xl/workbook.xml': named('First', 'Second', 'Third') };
  assert.deepEqual(sheetsLeft(readXlsx(book(three), { all: true })).map((n) => n.fix), ['1 sheet left out: "Third"; no cells to read there']);
  assert.deepEqual(sheetsLeft(readXlsx(book(three))).map((n) => n.count), [1, 1]);
  const chart = { 'xl/_rels/workbook.xml.rels': rels.replace('Id="rId2"', 'Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chartsheet"'), 'xl/worksheets/sheet2.xml': `<chartsheet ${NS}/>` };
  assert.deepEqual(sheetsLeft(readXlsx(book(chart), { all: true })).map((n) => n.fix), ['1 sheet left out: "Second"; no cells to read there']);
  const noCells = ['1 sheet left out: "Second"; no cells to read there'];
  assert.deepEqual(sheetsLeft(readXlsx(book(chart))).map((n) => n.fix), noCells, 'a chart sheet that did not come in');
  assert.deepEqual(sheetsLeft(readXlsx(book(chart), { sheet: 'Second' })).map((n) => n.fix), noCells, 'a chart sheet --sheet chose');
  assert.deepEqual(sheetsLeft(readXlsx(book({ 'xl/_rels/workbook.xml.rels': rels.replace('worksheets/sheet2.xml', 'worksheets/gone.xml') }))).map((n) => n.fix), noCells, 'a sheet whose file is not there');
  const spent = readXlsx(book({ 'xl/worksheets/sheet1.xml': sheet(`<row>${'<c/>'.repeat(1000)}</row>`.repeat(1000)) }), { all: true });
  assert.deepEqual(sheetsLeft(spent).map((n) => n.fix), ['1 sheet left out: "Second"; portable-doc import --sheet <name> brings one in']);
});

test('sheet names in the notice are safe to print and cut short, and past 500 only counted', () => {
  const [one] = sheetsLeft(readXlsx(book({ 'xl/workbook.xml': named('First', `&#x202E;${'x'.repeat(200)}`) })));
  assert.ok(one.fix.startsWith('1 sheet left out: "\\u202e'), one.fix);
  assert.ok(one.fix.length < 200, one.fix);
  const many = Array.from({ length: 601 }, (_, i) => `S${i}`);
  const [, rest] = sheetsLeft(readXlsx(book({ 'xl/workbook.xml': named(...many) })));
  assert.equal(rest.count, 599);
  assert.ok(rest.fix.includes('"S501", and 99 more; '), rest.fix.slice(-120));
});

// The text of number `v` under number format `id`, or under format code `code`.
function written(v, id, code = '', date1904 = false) {
  const one = {
    'xl/workbook.xml': date1904 ? named('First').replace('<sheets>', '<workbookPr date1904="1"/><sheets>') : named('First'),
    'xl/styles.xml': `<?xml version="1.0"?><styleSheet ${NS}><numFmts count="1"><numFmt numFmtId="164" formatCode="${code.replaceAll('"', '&quot;')}"/></numFmts><cellXfs count="1"><xf numFmtId="${id}"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': sheet(`<row><c s="0"><v>${v}</v></c></row>`),
  };
  return readXlsx(book(one), { head: false }).doc.blocks[0].rows[0][0][0].value;
}

test('a time is written as a time: Excel\'s own formats, a workbook\'s own, and hours in all', () => {
  const half = 0.5625; // 13:30
  const quarter = 0.5625 + 15 / 86400; // 13:30:15
  for (const [v, id, want] of [[half, 18, '13:30'], [quarter, 19, '13:30:15'], [half, 20, '13:30'], [quarter, 21, '13:30:15'], [330.5 / 86400, 45, '05:30'], [1.5, 46, '36:00:00'], [330.5 / 86400, 47, '05:30.5']]) assert.equal(written(v, id), want, `format ${id}`);
  for (const [v, code, want] of [
    [half, 'h:mm', '13:30'], [half, 'h:mm AM/PM', '13:30'], [half, '[$-409]h:mm\\ AM/PM;@', '13:30'], [quarter, '[$-F400]h:mm:ss\\ AM/PM', '13:30:15'],
    [half, 'hh"."mm', '13:30'], [half, 'h AM/PM', '13:30'], [0.6770833333333334, 'hh:mm;@', '16:15'], [9 / 24, 'h:mm', '09:00'], [0, 'h:mm', '00:00'],
    [1.5, '[h]:mm', '36:00'], [1.5 / 24, '[h]:mm', '1:30'], [100, '[hh]:mm:ss', '2400:00:00'], [1.5 / 24, '[mm]:ss', '90:00'],
  ]) assert.equal(written(v, 164, code), want, code);
});

test('a time just short of the next hour is never 24:00 or 23:60; what is no time stays as it was', () => {
  assert.equal(written(0.99999, 20), '23:59');
  assert.equal(written(0.99999, 21), '23:59:59');
  assert.equal(written(0.999999, 21), '23:59:59');
  assert.equal(written(0.99999, 164, '[h]:mm'), '23:59');
  assert.equal(written(1, 164, '[h]:mm'), '24:00');
  assert.equal(written(-0.0625, 164, '[h]:mm'), '-0.0625');
  assert.equal(written(46358.5625, 22), '2026-12-02 13:30');
  assert.equal(written(46358.5625, 164, 'yyyy-mm-dd hh:mm'), '2026-12-02 13:30');
  assert.equal(written(46358, 14), '2026-12-02');
  assert.equal(written(46358, 164, 'mmmm'), '46358');
  assert.equal(written(0.5625, 0), '0.5625');
  assert.equal(written(0.5625, 10), '56.25%');
});

test('a date with a time is written with every part its format shows, on a 24-hour clock', () => {
  const day = 46381; // 2026-12-25
  const at = (h, m, s) => day + (h * 3600 + m * 60 + s) / 86400;
  for (const [v, code, want] of [
    [at(13, 30, 15), 'yyyy-mm-dd hh:mm:ss', '2026-12-25 13:30:15'], [at(13, 30, 0), 'yyyy-mm-dd hh:mm:ss', '2026-12-25 13:30:00'],
    [at(13, 30, 15.25), 'yyyy-mm-dd hh:mm:ss.0', '2026-12-25 13:30:15.2'], [at(13, 30, 15.25), 'yyyy-mm-dd hh:mm:ss.000', '2026-12-25 13:30:15.250'],
    [at(13, 30, 15), 'd/m/yyyy h:mm AM/PM', '2026-12-25 13:30'], [at(1, 30, 15), 'd/m/yyyy h:mm AM/PM', '2026-12-25 01:30'],
    [at(13, 30, 15), '[$-409]m/d/yy h:mm:ss\\ AM/PM;@', '2026-12-25 13:30:15'], [at(13, 30, 15), 'h:mm a/p d/m/yyyy', '2026-12-25 13:30'],
    [at(0, 5, 0), 'd/m/yyyy h:mm AM/PM', '2026-12-25 00:05'], [at(12, 5, 0), 'd/m/yyyy h:mm AM/PM', '2026-12-25 12:05'],
    [at(13, 30, 15), 'yyyy-mm-dd mm:ss', '2026-12-25 13:30:15'], [at(13, 30, 15), 'yyyy-mm-dd [h]:mm', '2026-12-25 13:30'],
    [at(13, 30, 15), 'yyyy-mm-dd h:mm', '2026-12-25 13:30'], [at(13, 30, 15), 'yyyy-mm-dd', '2026-12-25'],
  ]) assert.equal(written(v, 164, code), want, code);
  assert.equal(written(at(13, 30, 15), 22), '2026-12-25 13:30');
  for (const code of ['ddd AM/PM', 'd/m/yyyy AM/PM', 'yyyy-mm-dd a/p']) assert.deepEqual([1, 13].map((h) => written(at(h, 30, 0), 164, code)), ['2026-12-25 01:30', '2026-12-25 13:30'], code);
  // What is smaller than the last unit written is cut: no next second, minute or day.
  for (const [code, want] of [['hh:mm:ss.000', '23:59:59.999'], ['hh:mm:ss.0', '23:59:59.9'], ['hh:mm:ss', '23:59:59'], ['h:mm AM/PM', '23:59']]) {
    assert.equal(written(at(23, 59, 59.999), 164, `yyyy-mm-dd ${code}`), `2026-12-25 ${want}`, code);
  }
  assert.equal(written(at(13, 30, 15) - 1462, 164, 'd/m/yyyy h:mm:ss AM/PM', true), '2026-12-25 13:30:15', 'a 1904 workbook');
  assert.equal(written(at(13, 30, 15), 164, '[&gt;1]yyyy-mm-dd h:mm:ss;h:mm'), '2026-12-25 13:30', 'a condition: as before');
  assert.equal(written(at(13, 30, 0), 164, '[&gt;1]d/m/yyyy h:mm AM/PM;h:mm'), `${at(13, 30, 0)}`, 'a condition: as before');
  assert.equal(written(60.5, 164, 'yyyy-mm-dd h:mm:ss AM/PM'), '60.5', 'out of range');
});

test('a time format that picks its section by a condition keeps the raw number, so no day or hour is lost', () => {
  for (const [v, code] of [[1.5, '[<1]h:mm;[h]:mm'], [8, '[<1]h:mm;[h]:mm'], [0.5625, '[<0.0416666]mm:ss;h:mm:ss'], [1.5, '[<1]mm:ss;[h]:mm'], [1.5, 'h:mm;[>=2][h]:mm'], [1.5, '[Red][=1.5]h:mm;h:mm']]) {
    assert.equal(written(v, 164, code.replaceAll('<', '&lt;')), `${v}`, code);
  }
  assert.equal(written(0.5625, 164, 'h:mm"[&lt;1]"'), '13:30', 'a condition in quotes is only words');
});

test('a column of times is text, not num', () => {
  const styled = `<?xml version="1.0"?><styleSheet ${NS}><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="20"/></cellXfs></styleSheet>`;
  const rota = sheet('<row><c t="inlineStr"><is><t>Start</t></is></c><c t="inlineStr"><is><t>Staff</t></is></c></row><row><c s="1"><v>0.5625</v></c><c><v>3</v></c></row>');
  assert.deepEqual(readXlsx(book({ 'xl/workbook.xml': named('First'), 'xl/styles.xml': styled, 'xl/worksheets/sheet1.xml': rota })).doc.blocks, [
    { type: 'table', head: [text('Start'), text('Staff')], rows: [[text('13:30'), text('3')]], cols: [{ type: 'text' }, { type: 'num' }] },
  ]);
});
