// SPDX-License-Identifier: Apache-2.0
// A table of numbers as a chart block and back: table-chart.js, the lsp's Make a chart and Show as table,
// and `portable-doc table --to-chart / --from-chart`.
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
const MONTHS = { type: 'table', id: 'sales', caption: 'Sales by month', head: [t('Month'), t('North'), t('South')], rows: [[t('Jan'), t('1,200'), t('12%')], [t('Feb'), t('1,350'), t('15%')], [t('Mar'), t('980'), t('9.5%')]] };
const PRODUCTS = { type: 'table', id: 'stock', head: [t('Product'), t('Units')], rows: [[t('Rope'), t('40')], [t('Anchor'), t('7')], [t('Buoy'), t('12')]] };
const GAPS = { type: 'table', id: 'gaps', head: [t('Item'), t('Price')], rows: [[t('Rope'), t('12')], [t('Chain'), t('n/a')]] };

test('a table of months with two number columns becomes a line chart with two named series', () => {
  const series = [{ label: 'North', points: [1200, 1350, 980] }, { label: 'South', points: [12, 15, 9.5] }];
  const axes = { xTitle: 'Month', xLabels: ['Jan', 'Feb', 'Mar'] };
  assert.deepEqual(tableToChart(MONTHS).block, { type: 'chart', id: 'sales', caption: 'Sales by month', kind: 'line', axes, series });
  const years = { ...PRODUCTS, rows: [[t('2022'), t('1')], [t('2023'), t('2')], [t('2024'), t('3')]] };
  assert.equal(tableToChart(years).block.kind, 'line', 'years in order make a line');
});

test('a table of products becomes a bar chart, and converting back gives the original table', () => {
  const chart = tableToChart(PRODUCTS).block;
  assert.equal(chart.kind, 'bars');
  assert.deepEqual(chart.series, [{ label: 'Units', points: [40, 7, 12] }]);
  assert.ok(validate({ blocks: [chart] }).ok);
  assert.deepEqual(chartToTable(chart).block, PRODUCTS);
  const plain = { ...MONTHS, rows: MONTHS.rows.map(([m], i) => [m, t(`${100 + i}`), t(`${7 - i}`)]) };
  assert.deepEqual(chartToTable(tableToChart(plain).block).block, plain, 'caption, id and head come back too');
});

test('a column with "n/a" makes the action unavailable with a reason', () => {
  assert.match(tableToChart(GAPS).reason, /column "Price" holds "n\/a" in body row 2, not a number/);
  assert.match(tableToChart({ ...PRODUCTS, head: [t('A'), t('B'), t('C'), t('D'), t('E'), t('F')], rows: [[t('x'), t('1'), t('2'), t('3'), t('4'), t('5')]] }).reason, /at most 4 series/);
  assert.match(tableToChart({ ...PRODUCTS, head: undefined }).reason, /head row/);
  assert.match(chartToTable({ type: 'chart', series: [{ label: 'a', points: [1, 'x'] }] }).reason, /more than a list of numbers/);
});

const URI = 'file:///tmp/doc.json';
/** The lsp's table-chart actions with the cursor on the first line holding `needle`. */
function actions(text, needle) {
  const lines = text.split('\n');
  const line = lines.findIndex((l) => l.includes(needle));
  const position = { line, character: lines[line].indexOf(needle) };
  return tableChartActions(text, { textDocument: { uri: URI }, range: { start: position, end: position }, context: { diagnostics: [] } });
}
/** `text` after the one edit of `action`. */
function applied(text, action) {
  const [{ range, newText }] = action.edit.changes[URI];
  const starts = [0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  return text.slice(0, at(range.start)) + newText + text.slice(at(range.end));
}

test('the lsp offers Make a chart on a table and Show as table on a chart, disabled with the reason when it cannot', () => {
  const text = `${JSON.stringify({ blocks: [PRODUCTS, GAPS] }, null, 2)}\n`;
  const [make] = actions(text, '"Anchor"');
  assert.deepEqual([make.title, make.kind], ['Make a chart', 'refactor.rewrite.table.chart']);
  const charted = applied(text, make);
  const doc = JSON.parse(charted);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks[0], tableToChart(PRODUCTS).block);
  const [show] = actions(charted, '"Units"');
  assert.deepEqual([show.title, show.kind], ['Show as table', 'refactor.rewrite.chart.table']);
  assert.deepEqual(JSON.parse(applied(charted, show)).blocks[0], PRODUCTS);
  const [off] = actions(text, '"n/a"');
  assert.equal(off.edit, undefined);
  assert.match(off.disabled.reason, /"n\/a"/);
  assert.deepEqual(tableChartActions(text, { textDocument: { uri: URI }, range: make.edit.changes[URI][0].range, context: { only: ['quickfix'] } }), []);
});

/** Runs `table <file holding blocks> ...args`; returns { status, stdout, stderr, doc }, doc as the file holds it after. */
async function table(blocks, ...args) {
  const file = path.join(tmp, `doc-${args.join('')}.json`);
  fs.writeFileSync(file, JSON.stringify({ blocks }));
  const r = { stdout: '', stderr: '' };
  r.status = await main(['table', file, ...args], { stdout: (x) => void (r.stdout += x), stderr: (x) => void (r.stderr += x), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  r.doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  return r;
}

test('table --to-chart writes the chart and the doc validates; --from-chart turns it back', async () => {
  const made = await table([MONTHS], '--to-chart', 'sales', '--write');
  assert.equal(made.status, 0, made.stderr);
  assert.match(made.stdout, /: table \/blocks\/0 made a line chart\n$/);
  assert.ok(validate(made.doc).ok);
  assert.deepEqual(made.doc.blocks[0], tableToChart(MONTHS).block);
  const back = await table(made.doc.blocks, 'sales', '--from-chart', '--write');
  assert.equal(back.status, 0, back.stderr);
  assert.deepEqual(back.doc.blocks[0].head, MONTHS.head);
  const refused = await table([GAPS], 'gaps', '--to-chart', '--write');
  assert.equal(refused.status, 1, refused.stderr);
  assert.match(refused.stderr, /"n\/a" in body row 2/);
  assert.deepEqual(refused.doc.blocks[0], GAPS, 'nothing is written');
  assert.match((await table([PRODUCTS], 'stock', '--from-chart')).stderr, /is a table block, not a chart/);
  assert.equal((await table([PRODUCTS], 'stock', 'sort', '--to-chart')).status, 2, 'an action with --to-chart is a usage error');
});

test('points too large or too small for plain digits come back from the table as the same chart', () => {
  const chart = { type: 'chart', id: 'dose', kind: 'bars', axes: { xTitle: 'Sample', xLabels: ['A', 'B', 'C', 'D'] }, series: [{ label: 'Dose', points: [1e-7, -2.5e-7, 1e21, 1.5e300] }] };
  const table = chartToTable(chart).block;
  const cells = table.rows.map(([, c]) => c[0].value);
  assert.equal(cells.join('|'), `0.0000001|-0.00000025|1000000000000000000000|15${'0'.repeat(299)}`);
  assert.deepEqual(tableToChart(table).block, chart);
  const tiny = chartToTable({ ...chart, series: [{ label: 'Dose', points: [5e-324] }], axes: { xLabels: ['A'] } }).block;
  assert.equal(tiny.rows[0][1][0].value, `0.${'0'.repeat(323)}5`);
  assert.equal(tableToChart(tiny).block.series[0].points[0], 5e-324);
});
