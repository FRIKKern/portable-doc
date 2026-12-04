// SPDX-License-Identifier: Apache-2.0
// A table of numbers as a chart and back (table-chart.js): the kind from the first column, a series per
// number column, the table back as it was, a reason for a cell that is no number; through
// `portable-doc table to-chart / from-chart` and the lsp's Make a chart / Show as table.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';
import { tableChartActions } from './lsp-table-chart.js';
import { chartToTable, tableToChart } from './table-chart.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-table-chart-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const t = (value) => [{ type: 'text', value }];
const table = (id, head, rows, extra = {}) => ({ id, type: 'table', ...extra, head: head.map(t), rows: rows.map((r) => r.map(t)) });
const MONTHS = table('visits', ['Month', 'Visits', 'Sign-ups'], [['Jan', '1,200', '40'], ['Feb', '1,350', '52'], ['Mar', '1,610', '61']], { caption: 'First quarter' });
const PRODUCTS = table('sales', ['Product', 'Sold'], [['Rope', '12'], ['Anchor', '3'], ['Buoy', '7']]);
const GAPPY = table('stock', ['Item', 'Count'], [['Rope', '10'], ['Chain', 'n/a']]);

test('a table of months with two number columns becomes a line chart with two named series', () => {
  const { chart } = tableToChart(MONTHS);
  assert.equal(chart.kind, 'line');
  assert.deepEqual(chart.series.map((s) => [s.label, s.points]), [['Visits', [1200, 1350, 1610]], ['Sign-ups', [40, 52, 61]]]);
  assert.deepEqual(chart.axes, { x: 'Month', xLabels: ['Jan', 'Feb', 'Mar'] });
  assert.deepEqual([chart.id, chart.type, chart.caption], ['visits', 'chart', 'First quarter']);
  assert.ok(validate({ blocks: [chart] }).ok);
});

test('a table of products becomes a bar chart, and ISO dates or rising numbers make a line', () => {
  const { chart } = tableToChart(PRODUCTS);
  assert.equal(chart.kind, 'bars');
  assert.deepEqual(chart.axes, { x: 'Product', y: 'Sold', xLabels: ['Rope', 'Anchor', 'Buoy'] });
  assert.equal(tableToChart(table('d', ['Day', 'n'], [['2026-01-02', '1'], ['2026-01-03', '2']])).chart.kind, 'line');
  assert.equal(tableToChart(table('y', ['Year', 'n'], [['2024', '1'], ['2025', '2']])).chart.kind, 'line');
  assert.equal(tableToChart(table('z', ['Size', 'n'], [['10', '1'], ['2', '2']])).chart.kind, 'bars', 'numbers out of order are labels');
});

test('converting back gives the original table, cells such as 1,200 and 12 MB as written', () => {
  for (const original of [MONTHS, PRODUCTS, table('m', ['File', 'Size'], [['a', '12 MB'], ['b', '40%']])]) {
    assert.deepEqual(chartToTable(tableToChart(original).chart).table, original);
  }
  const edited = { ...tableToChart(PRODUCTS).chart };
  edited.series = [{ label: 'Sold', points: [5, 3, 7] }];
  assert.deepEqual(chartToTable(edited).table.rows.map((r) => r[1][0].value), ['5', '3', '7'], 'points win over stale cells');
});

test('a column with n/a makes the action unavailable with a reason', () => {
  assert.deepEqual(tableToChart(GAPPY), { reason: 'column "Count" has "n/a" in row 2, not a number' });
  assert.match(tableToChart(table('h', ['Only'], [['1']])).reason, /head row and at least two columns/);
  const text = `${JSON.stringify({ blocks: [GAPPY] }, null, 2)}\n`;
  const line = text.split('\n').findIndex((l) => l.includes('"Chain"'));
  const actions = tableChartActions(text, { textDocument: { uri: 'file:///tmp/a.json' }, range: { start: { line, character: 0 } }, context: { diagnostics: [] } });
  assert.deepEqual(actions, [{ title: 'Make a chart', kind: 'refactor.rewrite.table.chart', disabled: { reason: 'Not a chart: column "Count" has "n/a" in row 2, not a number' } }]);
});

test('the lsp offers Make a chart on a table and Show as table on the chart it gives', () => {
  const uri = 'file:///tmp/a.json';
  const ask = (text, needle) => {
    const line = text.split('\n').findIndex((l) => l.includes(needle));
    return tableChartActions(text, { textDocument: { uri }, range: { start: { line, character: 0 } }, context: { diagnostics: [] } });
  };
  const apply = (text, action) => {
    const [{ range, newText }] = action.edit.changes[uri];
    const lines = text.split('\n');
    const at = (p) => lines.slice(0, p.line).reduce((n, l) => n + l.length + 1, 0) + p.character;
    return text.slice(0, at(range.start)) + newText + text.slice(at(range.end));
  };
  const text = `${JSON.stringify({ blocks: [PRODUCTS] }, null, 2)}\n`;
  const [make] = ask(text, '"Anchor"');
  assert.equal(make.title, 'Make a chart');
  const charted = apply(text, make);
  assert.deepEqual(JSON.parse(charted).blocks[0], tableToChart(PRODUCTS).chart);
  const [show] = ask(charted, '"points"');
  assert.equal(show.title, 'Show as table');
  assert.deepEqual(JSON.parse(apply(charted, show)).blocks[0], PRODUCTS);
  assert.deepEqual(tableChartActions(text, { textDocument: { uri }, range: { start: { line: 5, character: 0 } }, context: { diagnostics: [], only: ['quickfix'] } }), []);
});

/** Runs `table <file holding blocks> ...args`; returns { status, stdout, stderr, doc }, doc as the file holds it after. */
let n = 0;
async function run(blocks, ...args) {
  const file = path.join(tmp, `doc-${n++}.json`);
  fs.writeFileSync(file, JSON.stringify({ title: 'Shop', blocks }));
  const r = { stdout: '', stderr: '' };
  r.status = await main(['table', file, ...args], { stdout: (x) => void (r.stdout += x), stderr: (x) => void (r.stderr += x), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  r.doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  return r;
}

test('table to-chart writes the chart and the doc validates; from-chart gives the table back', async () => {
  const made = await run([PRODUCTS], 'sales', 'to-chart', '--write');
  assert.deepEqual([made.status, made.stderr], [0, '']);
  assert.match(made.stdout, /table \/blocks\/0 made a chart\n$/);
  assert.deepEqual(made.doc.blocks[0], tableToChart(PRODUCTS).chart);
  assert.ok(validate(made.doc).ok);
  const back = await run(made.doc.blocks, 'sales', 'from-chart', '--write');
  assert.deepEqual([back.status, back.doc.blocks[0]], [0, PRODUCTS]);
  const refused = await run([GAPPY], 'stock', 'to-chart', '--write');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /not made a chart: column "Count" has "n\/a" in row 2, not a number/);
  assert.deepEqual(refused.doc.blocks[0], GAPPY);
  const wrong = await run([PRODUCTS], 'sales', 'from-chart');
  assert.deepEqual([wrong.status, /is a table block, not a chart/.test(wrong.stderr)], [1, true]);
});
