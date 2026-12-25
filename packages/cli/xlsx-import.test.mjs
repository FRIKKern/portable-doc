import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { editTable } from './commands/table.js';
import { tableToChart } from './table-chart.js';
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

const xml = (s) => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const A = (j) => String.fromCharCode(65 + j);
// A one-sheet workbook of `rows`: a string is a text cell, [v, code] the number v under number format `code` (a number: Excel's own of that id), null no cell.
function sheetOf(rows, opts = {}, tail = '') {
  const codes = [];
  const style = (code) => (codes.includes(code) ? codes.indexOf(code) : codes.push(code) - 1);
  const cells = rows.map((r, i) => `<row r="${i + 1}">${r.map((c, j) => (c === null ? '' : typeof c === 'string' ? `<c r="${A(j)}${i + 1}" t="inlineStr"><is><t>${xml(c)}</t></is></c>` : `<c r="${A(j)}${i + 1}" s="${style(c[1])}">${c[2] ? `<f>${c[2]}</f>` : ''}<v>${c[0]}</v></c>`)).join('')}</row>`).join('');
  const own = codes.flatMap((code, i) => (typeof code === 'string' ? [`<numFmt numFmtId="${200 + i}" formatCode="${xml(code)}"/>`] : []));
  const got = readXlsx(book({
    'xl/workbook.xml': named('First'),
    'xl/styles.xml': `<?xml version="1.0"?><styleSheet ${NS}><numFmts>${own.join('')}</numFmts><cellXfs>${codes.map((code, i) => `<xf numFmtId="${typeof code === 'number' ? code : 200 + i}"/>`).join('')}</cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': sheet(cells, tail),
  }), opts);
  const { head, rows: body, cols } = got.doc.blocks[0];
  const words = (row) => row.map((c) => c[0]?.value ?? '');
  return { ...(head ? { head: words(head) } : {}), rows: body.map(words), cols: cols?.map((c) => c.type), notices: got.notices, table: got.doc.blocks[0] };
}
// The words of number `v` under `code` where its unit stands beside it; no notice may come with them.
const besideOf = (v, code) => {
  const got = sheetOf([[[v, code]]], { head: false });
  assert.deepEqual(got.notices, [], code);
  return got.rows[0][0];
};

test('a unit every number of a column shares goes in the column\'s name, in one notice; the numbers stay as they were, num', () => {
  const kg = '0.00" kg"';
  const kr = '[$kr-414]\\ #,##0.00;[$kr-414]\\ -#,##0.00';
  const got = sheetOf([['Item', 'Weight', 'Price', 'Count'], ['Kelp', [12.5, kg], [1234.5, kr], [3, 0]], ['Reef', null, [-2, kr], [4, 0]], ['Rock', [100, kg, 'B2*8'], [0, kr], [5, 0]]]);
  assert.deepEqual(got.head, ['Item', 'Weight (kg)', 'Price (kr)', 'Count']);
  assert.deepEqual(got.rows, [['Kelp', '12.50', '1234.50', '3'], ['Reef', '', '-2.00', '4'], ['Rock', '100.00', '0.00', '5']]);
  assert.deepEqual(got.cols, ['text', 'num', 'num', 'num']);
  assert.deepEqual(got.notices, [{ code: 'xlsx_units_in_head', path: '/blocks/0', count: 2, fix: '2 columns have their unit in the name in First: "Weight (kg)", "Price (kr)"' }]);
});

test('each listed unit is read: money before or after the number, the others only after it', () => {
  for (const unit of ['$', '€', '£', '¥', 'kr', 'kr.', 'NOK', 'SEK', 'DKK', 'EUR', 'USD', 'GBP', 'CHF', 'JPY']) {
    assert.equal(besideOf(5, `"${unit} "0`), `${unit} 5`);
    assert.equal(besideOf(5, `0" ${unit}"`), `5 ${unit}`);
    assert.equal(besideOf(-5, `[$${unit}-414]\\ 0`), `-${unit} 5`);
    assert.deepEqual(sheetOf([['Price'], [[5, `0" ${unit}"`]]]).head, [`Price (${unit})`]);
  }
  for (const unit of ['mm', 'cm', 'km', 'ft', 'mg', 'g', 'kg', 'lb', 'ml', 'cl', 'dl', 'l', 'm2', 'm²', 'm3', 'm³', 'stk', 'pcs']) {
    assert.equal(besideOf(5, `0" ${unit}"`), `5 ${unit}`);
    assert.equal(besideOf(5, `"${unit} "0`), '5', `${unit} before the number may be a name`);
    assert.deepEqual(sheetOf([['Size'], [[5, `0" ${unit}"`]]]).head, [`Size (${unit})`]);
  }
});

test('a listed unit is read in ordinary number and accounting formats, with a minus, brackets, red or a dash for zero', () => {
  const kr = '_-[$kr-414]\\ * #,##0.00_-;-[$kr-414]\\ * #,##0.00_-;_-[$kr-414]\\ * "-"??_-;_-@_-';
  const euro = '_-* #,##0.00\\ [$€-407]_-;\\-* #,##0.00\\ [$€-407]_-;_-* "-"??\\ [$€-407]_-;_-@_-';
  const dollar = '_("$"* #,##0_);_("$"* \\(#,##0\\);_("$"* "-"_);_(@_)';
  for (const [v, code, want] of [
    [12.5, kr, 'kr 12.50'], [-12.5, kr, '-kr 12.50'], [0, kr, 'kr 0.00'],
    [12.5, euro, '12.50 €'], [-12.5, euro, '-12.50 €'], [0, euro, '0.00 €'],
    [12, dollar, '$ 12'], [-12, dollar, '-$ 12'], [0, dollar, '$ 0'],
    [-5, '"$"#,##0_);\\("$"#,##0\\)', '-$5'], [-5, '"$"#,##0_);[Red]\\("$"#,##0\\)', '-$5'], [-5, '#,##0\\ "kr";[Red]\\-#,##0\\ "kr"', '-5 kr'], [-5, '0" kg";(0)" kg"', '-5 kg'], [-5, '0" kg"', '-5 kg'],
    [12.5, '$0.00', '$12.5'], [12.5, '\\$0.00', '$12.50'], [12.5, '0.00\\ \\k\\r', '12.50 kr'], [12.5, '0.0#" kg"', '12.5 kg'], [1234.5, '#,##0.00\\ [$€-2]', '1234.50 €'], [12.5, '[$€-x-euro2]\\ 0.00', '€ 12.50'], [12.5, '[$$-en-US]0.00', '$12.50'], [12, '[$USD]\\ 0', 'USD 12'], [12, '0"kg"', '12kg'],
    [5, '0" kg";-0" kg";0" kg";@" s"', '5 kg'],
  ]) assert.equal(besideOf(v, code), want, `${v} as ${code}`);
});

test('every other format comes in as before: the same text, type and column name, and no notice', () => {
  for (const [why, ...cases] of [
    ['elapsed seconds, stored in days', [0.000125, '[ss].00" s"', '0.000125'], [0.000125, '[s].000\\ "sec"', '0.000125']],
    ['dates and times', [1.5, '[h]:mm', '36:00'], [1.5, '[h]" kg"', '36:00'], [0.5625, 'h" h "mm" min"', '13:30'], [46358, 'd". "mm" "yyyy', '2026-12-02'], [46358, 'mmmm', '46358'], [1.5, '[<1]mm:ss.0;[h]:mm', '1.5'], [46358, 14, '2026-12-02']],
    ['units of time, and letters that may be one', [5, '0" s"', '5'], [5, '0" min"', '5'], [5, '0" h"', '5'], [5, '0" t"', '5'], [5, '0" m"', '5']],
    ['numbers and codes with words', [5, '"INV"-0', '5'], [5, '"INV-"0', '5'], [5, '"No. "0', '5'], [5, '"kg "0', '5'], [5, '0"-pack"', '5'], [12, '0"000 kr"', '12'], [12, '0"000"', '12'], [5, '"1"0" kg"', '5'], [5, '0"0 kg"', '5']],
    ['other words and signs', [5, '0"+ years"', '5'], [5, '0"+ kg"', '5'], [5, '0" in"', '5'], [5, '0" per kg"', '5'], [90, '0" kr/m2"', '90'], [12, '"kr "0" kg"', '12'], [12, '"kr "0" kr"', '12'], [5, '0" KG"', '5'], [5, '0" (kg)"', '5'], [5, '"("0" kg)"', '5'], [5, '-0" kg"', '5'], [5, '0"  kg"', '5'], [5, '0" k"_-"g"', '5'], [12.5, '0.00 kg', '12.5'], [12.5, 'General" kg"', '12.5'], [12.5, '[Red]0.00" kg"', '12.50'], [12.5, '0.00"%"', '12.50'], [5, '0"_x0003_"" kg"', '5']],
    ['a price with ,-', [100, '"kr" #,##0",-"', '100'], [100, '#,##0",- kr"', '100']],
    ['fractions', [0.5, '# ?/2', '0.5'], [0.25, '# ?/4', '0.25'], [0.375, '# ?/8', '0.375'], [0.375, '# ??/16" kg"', '0.375'], [0.5, '# ?/?', '0.5'], [0.3, '# ?/10', '0.3'], [0.3, '# ??/100', '0.3']],
    ['percents and powers of ten', [0.25, '0.00%', '25.00%'], [0.25, '0%" kg"', '25%'], [1234.5, '0.00E+00', '1234.5'], [1234.5, '0.00E+00" kg"', '1234.5']],
    ['scaled numbers', [12500000, '0.0,,"M"', '12500000'], [12500, '0.0," kg"', '12500'], [12500, '#,##0," kr"', '12500'], [12500000, '0,.0" kg"', '12500000'], [12500000, '[$kr-414] #,##0.0,,', '12500000']],
    ['conditions', [1500, '[>=1000]0.0" t";0" kg"', '1500.0'], [12, '[<100]0" kg";0.0" kg"', '12'], [5551234, '[<=9999999]###-####;(###) ###-####', '5551234']],
    ['parts that differ', [-5, '0" kg";0" g"', '-5'], [5, '0" kg";-0', '5'], [5, '$0;-0$', '5'], [5, '0" kg";', '5'], [5, '0" kg";-0" kg";"none"', '5'], [5, '0" kg";@', '5'], [1, '"Yes";"No"', '1']],
    ['no unit', [12.5, '_-* #,##0.00_-;-* #,##0.00_-;_-* "-"??_-;_-@_-', '12.50'], [-12.5, '#,##0.00_);[Red](#,##0.00)', '-12.50'], [12.5, '[$-414]0.00', '12.50'], [12, '@', '12'], [12.5, 0, '12.5'], [12, 41, '12'], [12.5, 44, '12.5']],
  ]) for (const [v, code, want] of cases) {
    const got = sheetOf([['Weight'], [[v, code]]]);
    const type = /^-?[\d.]+$/.test(want) ? ['num'] : undefined;
    assert.deepEqual([got.head, got.rows, got.cols, got.notices], [['Weight'], [[want]], type, []], `${why}: ${v} as ${code}`);
    assert.equal(besideOf(v, code), want, `${why}, no head: ${v} as ${code}`);
    assert.deepEqual(sheetOf([['Weight'], [[v, code]], [[3, '0" kg"']]]).rows[0], [want], `${why}, mixed: ${v} as ${code}`);
  }
});

test('a column name that has the unit as a word of its own is left alone; a letter in a word is not the unit', () => {
  const column = (head, code) => sheetOf([[head], [[12.5, code]]]);
  for (const [head, code] of [['Weight in kg', '0" kg"'], ['Weight KG', '0" kg"'], ['Weight (Kg)', '0" kg"'], ['重量（kg）', '0" kg"'], ['Price (kr)', '0" kr"'], ['Price (kr.)', '0" kr"'], ['Pris kr', '0" kr."'], ['kr', '"kr "0'], ['Price ($)', '$0'], ['Volume, l', '0" l"'], ['Volume [l]', '0" l"'], ['Volum i l', '0" l"'], ['Area (m²)', '0" m²"']]) {
    const got = column(head, code);
    assert.deepEqual([got.head[0], got.notices], [head, []], head);
  }
  for (const [head, code, want] of [['Program', '0" g"', 'Program (g)'], ['Kroner', '0" kr"', 'Kroner (kr)'], ['Plan g', '0" g"', 'Plan g (g)'], ['Price (kr/kg)', '0" kr"', 'Price (kr/kg) (kr)'], ['Weight ', '0" kg"', 'Weight (kg)'], ['Magnesium (Mg)', '0" mg"', 'Magnesium (Mg) (mg)']]) {
    assert.equal(column(head, code).head[0], want, head);
  }
  assert.equal(sheetOf([['Item', null], ['Kelp', [1, '0" kg"']]]).head[1], '(kg)', 'a column with no name');
});

test('a column with anything but one unit has each unit beside its number and keeps its name; so has a table with no head', () => {
  const kg = '0" kg"';
  for (const [cells, want] of [
    [[[12, kg], [300, '0" g"']], ['12 kg', '300 g']],
    [[[12, kg], [3, '0']], ['12 kg', '3']],
    [[[3, '0'], [12, kg]], ['3', '12 kg']],
    [[[12, kg], [0.25, '0%']], ['12 kg', '25%']],
    [[[12, kg], [46358, 14]], ['12 kg', '2026-12-02']],
    [[[12, kg], '3'], ['12 kg', '3']],
    [[[12, kg], 'not weighed', '3 t'], ['12 kg', 'not weighed', '3 t']],
  ]) {
    const got = sheetOf([['Weight'], ...cells.map((c) => [c])]);
    assert.deepEqual([got.head, got.rows.map((r) => r[0]), got.cols, got.notices], [['Weight'], want, undefined, []], JSON.stringify(cells));
  }
  assert.deepEqual(sheetOf([[[12, kg]], [[3, kg]]], { head: false }).rows, [['12 kg'], ['3 kg']]);
  assert.deepEqual(sheetOf([[[10, kg]], [[12, kg]]]).head, ['10 kg'], 'a head that is a number has its own unit');
  assert.deepEqual(sheetOf([['Size', null], [[12, kg], [3, '0" cm"']]], {}, '<mergeCells><mergeCell ref="A1:B1"/></mergeCells>').head, ['Size (kg)', 'Size (cm)'], 'a merged head');
});

test('a table whose units went to its head sorts and charts as before', async () => {
  const rows = (code) => [['Item', 'Weight'], ['a', [100, code]], ['b', [9.5, code]], ['c', [20, code]], ['d', [-3, code]]];
  const kg = sheetOf(rows('0.0" kg"')).table;
  const plain = sheetOf(rows('0.0')).table;
  const sorted = async (table, column) => (await editTable(table, 'sort', column, { numeric: true })).table.rows.map((r) => r[1][0].value);
  assert.deepEqual([kg.rows, kg.cols], [plain.rows, plain.cols]);
  assert.deepEqual(await sorted(kg, 'Weight (kg)'), ['-3.0', '9.5', '20.0', '100.0']);
  assert.deepEqual(await sorted(plain, 'Weight'), ['-3.0', '9.5', '20.0', '100.0']);
  assert.deepEqual(tableToChart(kg).block.series, [{ label: 'Weight (kg)', points: tableToChart(plain).block.series[0].points }]);
});
