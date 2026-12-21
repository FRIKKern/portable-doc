// SPDX-License-Identifier: Apache-2.0
// get --format csv writes a chart's data as CSV, and table --from-csv reads it back into the chart's
// series and x labels, keeping its kind, caption and axes; a cell that is not a number and a file
// outside the doc's folder are refused.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-chart-csv-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const chart = () => ({
  type: 'chart',
  id: 'sales',
  kind: 'bars',
  caption: 'Sales by quarter',
  axes: { min: 0, xLabels: ['Q1', 'Q2', 'Q3'] },
  series: [
    { label: 'North', points: [10, 12.5, -3] },
    { label: 'South, east', points: [4, 5, 6] },
  ],
});

// A folder with doc.json holding the chart: the doc's path.
function docWith(name, block = chart()) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'doc.json');
  fs.writeFileSync(file, `${JSON.stringify({ blocks: [{ type: 'paragraph', children: [{ type: 'text', value: 'Before' }] }, block] }, null, 2)}\n`);
  return file;
}
const chartIn = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).blocks[1];

test('get --format csv on a two-series chart writes a head row and one row per point', async () => {
  const r = await call(['get', docWith('get'), 'sales', '--format', 'csv']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'label,North,"South, east"\r\nQ1,10,4\r\nQ2,12.5,5\r\nQ3,-3,6\r\n');
});

test('table --from-csv with an edited file replaces the series, keeping kind, caption and the other axes', async () => {
  const file = docWith('edit');
  const csv = path.join(path.dirname(file), 'sales.csv');
  fs.writeFileSync(csv, 'label,North,West\r\nJan,1,7\r\nFeb,2.5,8\r\nMar,3,\r\nApr,4,\r\n');
  const r = await call(['table', file, 'sales', '--from-csv', csv, '--write']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /chart \/blocks\/1 read 2 series/);
  assert.deepEqual(chartIn(file), {
    type: 'chart',
    id: 'sales',
    kind: 'bars',
    caption: 'Sales by quarter',
    axes: { min: 0, xLabels: ['Jan', 'Feb', 'Mar', 'Apr'] },
    series: [
      { label: 'North', points: [1, 2.5, 3, 4] },
      { label: 'West', points: [7, 8] },
    ],
  });
});

test('exporting a chart and importing the file gives identical series and labels', async () => {
  const block = { ...chart(), series: [...chart().series, { label: '=sum', points: [1e-7, 2] }] };
  block.axes.xLabels = ['-Q1', 'Q2, late', 'Q3'];
  const file = docWith('round', block);
  const out = await call(['get', file, 'sales', '--format', 'csv']);
  assert.equal(out.status, 0, out.stderr);
  const csv = path.join(path.dirname(file), 'out.csv');
  fs.writeFileSync(csv, out.stdout);
  const r = await call(['table', file, 'sales', '--from-csv', csv, '--write']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(chartIn(file), block);
});

test('a label that starts with \' before =, +, - or @ keeps that \' through export and import', async () => {
  const block = { type: 'chart', id: 'sales', kind: 'bars', axes: { xLabels: ["'=SUM' calls", '=SUM', "''-x", "it's"] }, series: [{ label: "'+tax", points: [1, 2, 3, 4] }] };
  const file = docWith('apostrophe', block);
  const out = await call(['get', file, 'sales', '--format', 'csv']);
  assert.equal(out.status, 0, out.stderr);
  assert.equal(out.stdout, "label,''+tax\r\n''=SUM' calls,1\r\n'=SUM,2\r\n'''-x,3\r\nit's,4\r\n");
  const csv = path.join(path.dirname(file), 'out.csv');
  fs.writeFileSync(csv, out.stdout);
  const r = await call(['table', file, 'sales', '--from-csv', csv, '--write']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(chartIn(file), block);
});

test('a cell "n/a" in a series column is refused, naming it, and the doc is not changed', async () => {
  const file = docWith('bad');
  const before = fs.readFileSync(file, 'utf8');
  const csv = path.join(path.dirname(file), 'bad.csv');
  fs.writeFileSync(csv, 'label,North\nQ1,1\nQ2,n/a\n');
  const r = await call(['table', file, 'sales', '--from-csv', csv, '--write']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /line 3, column 2 \("North"\): "n\/a" is not a number/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('a ../outside.csv path is refused as outside the doc\'s folder', async () => {
  const file = docWith(path.join('inner', 'doc'));
  fs.writeFileSync(path.join(tmp, 'inner', 'outside.csv'), 'label,North\nQ1,1\n');
  const before = fs.readFileSync(file, 'utf8');
  const r = await call(['table', file, 'sales', '--from-csv', path.join(path.dirname(file), '..', 'outside.csv'), '--write']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /outside the doc's folder/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('--from-csv on a table block, or with an action, is refused', async () => {
  const file = docWith('kinds');
  const csv = path.join(path.dirname(file), 'a.csv');
  fs.writeFileSync(csv, 'label,North\nQ1,1\n');
  const r = await call(['table', file, '/blocks/0', '--from-csv', csv]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /is a paragraph block, not a chart/);
  const s = await call(['table', file, 'sales', 'transpose', '--from-csv', csv]);
  assert.equal(s.status, 2);
  assert.match(s.stderr, /no action/);
});
