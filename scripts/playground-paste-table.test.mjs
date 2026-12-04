// The playground's table paste: a range copied from a spreadsheet (Google Sheets or Excel HTML, or
// tab-separated plain text) goes in as one table block at the caret, with a head row when the first
// row is words over numbers, bold and italic kept, merged cells as spans, capped at MAX_PASTE_CELLS.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { MAX_PASTE_CELLS, pastedTable, sheetTable } from './playground/paste-table.js';

/** Every node under `value` of type `type`, inline nodes too. */
function all(value, type, out = []) {
  if (Array.isArray(value)) value.forEach((v) => all(v, type, out));
  else if (value && typeof value === 'object') {
    if (value.type === type) out.push(value);
    Object.values(value).forEach((v) => all(v, type, out));
  }
  return out;
}
const words = (value) => all(value, 'text').map((t) => t.value).join('');

// As Google Sheets puts a 3x4 range on the clipboard: styles on each <td>, a raw value beside the shown one.
const td = (style, words, extra = '') => `<td style="overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;${style}"${extra}>${words}</td>`;
const SHEETS = [
  '<meta charset="utf-8"><google-sheets-html-origin><style type="text/css"><!--td {border: 1px solid #cccccc;}br {mso-data-placement:same-cell;}--></style>',
  '<table xmlns="http://www.w3.org/1999/xhtml" cellspacing="0" cellpadding="0" dir="ltr" border="1" style="table-layout:fixed;font-size:10pt;font-family:Arial;width:0px;border-collapse:collapse;border:none" data-sheets-root="1">',
  '<colgroup><col width="100"/><col width="100"/><col width="100"/><col width="100"/></colgroup><tbody>',
  `<tr style="height:21px;">${['Item', 'Price', 'Share', 'Note'].map((w) => td('font-weight:bold;', w)).join('')}</tr>`,
  `<tr style="height:21px;">${td('', 'Tent')}${td('text-align:right;', '1,234.50', ' data-sheets-value="{&quot;1&quot;:3,&quot;3&quot;:1234.5}"')}${td('text-align:right;', '12 %')}${td('font-style:italic;color:#ff0000;', 'heavy')}</tr>`,
  `<tr style="height:21px;">${td('', 'Stove')}${td('text-align:right;', '40.00')}${td('text-align:right;', '3 %')}${td('', '', '')}</tr>`,
  `<tr style="height:21px;"><td colspan="2" rowspan="1" style="font-weight:bold;">Total</td>${td('text-align:right;', '15 %')}${td('', '<script>alert(1)</script>ok')}</tr>`,
  '</tbody></table></google-sheets-html-origin>',
].join('');
const SHEETS_PLAIN = 'Item\tPrice\tShare\tNote\nTent\t1,234.50\t12 %\theavy\nStove\t40.00\t3 %\t\nTotal\t\t15 %\tok';

const DOC = JSON.stringify({ blocks: [{ type: 'paragraph', id: 'p1', content: [{ type: 'text', value: 'Before' }] }, { type: 'paragraph', id: 'pasted-1', content: [{ type: 'text', value: 'After' }] }] }, null, 2);

test('a Google Sheets range of 3x4 with a bold header and a merged cell gives a table with a head row, bold kept and a span', () => {
  const caret = DOC.indexOf('"id": "p1"');
  const out = pastedTable(SHEETS, SHEETS_PLAIN, DOC, caret);
  assert.equal(out.at, '/blocks/1');
  assert.match(out.status, /^Pasted a table of 4 rows and 4 columns at \/blocks\/1, the first row as its head\./);
  const doc = JSON.parse(out.text);
  assert.deepEqual(validate(doc), { ok: true });
  const table = doc.blocks[1];
  assert.equal(table.type, 'table');
  assert.equal(table.id, 'pasted-2', 'an id already in the doc is skipped');
  assert.deepEqual(table.head.map(words), ['Item', 'Price', 'Share', 'Note']);
  assert.deepEqual(all(table.head, 'strong').map(words), ['Item', 'Price', 'Share', 'Note'], 'the bold the sheet gave each head cell is kept');
  assert.deepEqual(table.rows.map((r) => r.map(words)), [
    ['Tent', '1,234.50', '12 %', 'heavy'],
    ['Stove', '40.00', '3 %', ''],
    ['Total', '', '15 %', 'ok'],
  ]);
  assert.deepEqual(all(table.rows, 'em').map(words), ['heavy'], 'italic kept, colour dropped');
  assert.deepEqual(all(table.rows, 'strong').map(words), ['Total']);
  assert.deepEqual(table.spans, [{ row: 2, col: 0, colspan: 2, rowspan: 1 }]);
  assert.doesNotMatch(out.text, /script|alert|data-sheets|color/, 'the sanitiser drops the script; no sheet styling is kept');
});

test('tab-separated plain text of 5 lines gives a table; numbers keep their shown text', () => {
  const plain = 'City\tPeople\tGrowth\r\nOslo\t709,037\t1.2 %\r\nBergen\t291,940\t0,8 %\r\n"Tromsø\nnorth"\t$77,544\t(0.3)\r\nBodø\t53 712\t-2%\r\n';
  const range = sheetTable('', plain);
  assert.equal(range.rows, 5);
  assert.equal(range.cols, 3);
  assert.equal(range.head, true);
  const { table } = range;
  assert.deepEqual(table.head.map(words), ['City', 'People', 'Growth']);
  assert.deepEqual(table.rows.map((r) => r.slice(1).map(words)), [
    ['709,037', '1.2 %'],
    ['291,940', '0,8 %'],
    ['$77,544', '(0.3)'],
    ['53 712', '-2%'],
  ]);
  assert.ok(all(table.rows, 'text').every((t) => typeof t.value === 'string'), 'no cell is reparsed as a number');
  assert.equal(words(table.rows[2][0]), 'Tromsø\nnorth', 'a quoted cell keeps its line break');
  const out = pastedTable('', plain, '', null);
  assert.equal(out.at, '/blocks/0', 'an empty editor gets a new doc of the table');
  assert.deepEqual(validate(JSON.parse(out.text)), { ok: true });
});

test('no head row when the first row holds a number or nothing below does', () => {
  assert.equal(sheetTable('', 'Year\t2025\nOslo\t3').head, false);
  assert.equal(sheetTable('', 'a\tb\nc\td').head, false);
  assert.equal(sheetTable('', 'a\tb\nc\td').table.head, undefined);
});

test('a single cell pastes as text, as now; text that is no range is left to the HTML paste', () => {
  const excelOne = '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body><table><tr><td class=xl65>42</td></tr></table></body></html>';
  assert.deepEqual(pastedTable(excelOne, '42', DOC, 0), { plain: true });
  assert.equal(pastedTable('', '42', DOC, 0), null);
  assert.equal(pastedTable('', 'one line\twith a tab', DOC, 0), null);
  assert.equal(pastedTable('', 'a\tb\nc', DOC, 0), null, 'lines of different cell counts are no range');
  assert.equal(pastedTable('<table><tr><td>a</td><td>b</td></tr></table>', 'a b', DOC, 0), null, 'a web page table is not a sheet range');
});

test('Excel marks bold by a class in its <style>', () => {
  const excel = '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><style><!--.xl65\n\t{font-weight:700;}--></style></head><body><table><tr><td class=xl65>Name</td><td class=xl65>Qty</td></tr><tr><td>Rope</td><td>3</td></tr></table></body></html>';
  const { table } = sheetTable(excel, 'Name\tQty\nRope\t3');
  assert.deepEqual(all(table.head, 'strong').map(words), ['Name', 'Qty']);
});

test('20,000 cells are cut at 10,000 with a notice', () => {
  const plain = Array.from({ length: 2000 }, (_, i) => Array.from({ length: 10 }, (_, j) => `r${i}c${j}`).join('\t')).join('\n');
  const out = pastedTable('', plain, DOC, null);
  const table = JSON.parse(out.text).blocks[2];
  assert.equal(table.rows.length * table.rows[0].length, MAX_PASTE_CELLS);
  assert.match(out.status, /The range had 2,000 rows; the first 1,000 rows are pasted \(10,000 cells at most\)\./);
});

test('undo restores the doc: the paste is one edit of the whole text, the old blocks kept as they were', () => {
  const before = DOC;
  const out = pastedTable('', 'a\tb\n1\t2', DOC, null);
  assert.equal(DOC, before, 'the editor text is not changed in place');
  const doc = JSON.parse(out.text);
  assert.deepEqual({ blocks: doc.blocks.filter((b) => b.type !== 'table') }, JSON.parse(before), 'taking the table out gives the doc before the paste');
  assert.deepEqual(pastedTable('', 'a\tb\n1\t2', DOC, DOC.indexOf('Before') + 2), { plain: true }, 'inside a JSON string it pastes as text');
});
