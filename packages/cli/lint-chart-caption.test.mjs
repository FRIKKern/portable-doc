// SPDX-License-Identifier: Apache-2.0
// lint's chart-caption: a chart, bar chart or diagram with no caption, a chart of two or more series with an unnamed
// one, and a line or bar chart with no axis labels; off until lint.chartCaption, on under the strict profile, not
// fixed by lint --fix, and the same rows from MCP lint.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-chart-caption-'));
fs.mkdirSync(path.join(tmp, '.git'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const axes = { xLabels: ['Mon', 'Tue', 'Wed'] };
const high = { label: 'High water (m)', points: [4.1, 4.4, 4.2] };
const low = { label: 'Low water (m)', points: [0.6, 0.4, 0.5] };
const chart = (extra) => ({ type: 'chart', kind: 'line', caption: 'Tides at the harbour, Monday to Wednesday', series: [high], axes, ...extra });
const on = (blocks) => lint(blocks, String, { chartCaption: true }).filter((p) => p.rule === 'chart-caption');

async function call(args, cwd) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(cwd);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

test('a chart with no caption, a two-series chart with an unnamed series and a line chart with no axis labels each give chart-caption', () => {
  assert.deepEqual(on([chart({ caption: '' })]), [{ rule: 'chart-caption', path: '/blocks/0', message: 'the line chart has no caption, so readers and screen readers are left to guess what it shows; give it a caption that says so' }]);
  assert.deepEqual(on([chart({ caption: undefined })]).length, 1, 'a missing caption too');
  assert.deepEqual(on([chart({ series: [high, { points: [0.6, 0.4, 0.5] }] })]), [{ rule: 'chart-caption', path: '/blocks/0', message: 'of the line chart\'s 2 series, series 2 has no name, so its legend reads "series 2"; give each series a label' }]);
  assert.match(on([chart({ series: [{ points: [1] }, high, { label: ' ', points: [2] }] })])[0].message, /series 1 and 3 have no names/);
  assert.deepEqual(on([chart({ axes: undefined })]), [{ rule: 'chart-caption', path: '/blocks/0', message: 'the line chart has no axis labels, so readers cannot tell what its points stand for; give axes.xLabels, or an axis title' }]);
  assert.match(on([chart({ kind: 'bars', axes: { min: 0 } })])[0].message, /^the bar chart has no axis labels/);
});

test('a captioned single-series chart with axis labels is fine; one unnamed series alone, an axis title and a pie chart need no more', () => {
  assert.deepEqual(on([chart()]), []);
  assert.deepEqual(on([chart({ series: [{ points: [4.1, 4.4, 4.2] }] })]), [], 'a single series needs no name');
  assert.deepEqual(on([chart({ series: [high, low] })]), []);
  assert.deepEqual(on([chart({ axes: { xTitle: 'Day' } })]), [], 'an axis title counts');
  assert.deepEqual(on([chart({ kind: 'pie', axes: undefined })]), [], 'a pie chart has no axes');
});

test('a diagram or bar chart with no caption gives chart-caption, nested ones too; a captioned one does not', () => {
  const diagram = { type: 'diagram', source: 'graph TD\n  A-->B' };
  assert.deepEqual(on([diagram]), [{ rule: 'chart-caption', path: '/blocks/0', message: 'the diagram has no caption, so readers and screen readers are left to guess what it shows; give it a caption that says so' }]);
  assert.deepEqual(on([{ ...diagram, caption: 'How a doc reaches the site' }]), []);
  const bars = { type: 'bar-chart', bars: [{ label: 'North dock', value: 12 }] };
  assert.match(on([bars])[0].message, /^the bar chart has no caption/);
  assert.deepEqual(on([{ ...bars, title: 'Boats by dock' }]), []);
  const callout = { type: 'callout', tone: 'note', slots: { body: [diagram] } };
  assert.deepEqual(on([callout]).map((p) => p.path), ['/blocks/0/slots/body/0']);
});

test('off until lint.chartCaption; the strict profile turns it on; lint.severity applies; lint --fix leaves it; MCP lint gives the same rows', async () => {
  const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'High and low water this week.' }] }, chart({ caption: '', series: [high, { points: [0.6, 0.4, 0.5] }] }), { type: 'diagram', source: 'graph TD\n  A-->B' }] };
  assert.deepEqual(lint(doc.blocks, String).filter((p) => p.rule === 'chart-caption'), []);
  assert.equal(LINT_FIXABLE.has('chart-caption'), false);
  const dir = path.join(tmp, 'strict');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
  const plain = await call(['lint', '--json', 'doc.json'], dir);
  assert.deepEqual(JSON.parse(plain.stdout), [], plain.stderr);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ extends: 'strict' }));
  const strict = await call(['lint', '--json', 'doc.json'], dir);
  assert.equal(strict.status, 1, strict.stderr);
  const rows = JSON.parse(strict.stdout);
  assert.deepEqual(rows.map((p) => [p.rule, p.path]), [['chart-caption', '/blocks/1'], ['chart-caption', '/blocks/1'], ['chart-caption', '/blocks/2']]);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ extends: 'strict', lint: { severity: { 'chart-caption': 'error' } } }));
  assert.equal(JSON.parse((await call(['lint', '--json', 'doc.json'], dir)).stdout)[0].severity, 'error', 'lint.severity applies');
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { chartCaption: 'yes' } }));
  assert.match((await call(['lint', 'doc.json'], dir)).stderr, /"lint\.chartCaption" must be true or false/);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ extends: 'strict' }));
  assert.equal((await call(['lint', '--fix', 'doc.json'], dir)).status, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8')), doc, 'lint --fix writes no caption');

  const strip = (p) => ({ rule: p.rule, path: p.path, message: p.message });
  const viaProfile = (await callTool({}, 'lint', { doc, profile: 'strict' })).structuredContent.problems;
  assert.deepEqual(viaProfile.map(strip), rows.map(strip));
  const viaConfig = (await callTool({}, 'lint', { doc, config: { lint: { chartCaption: true } } })).structuredContent.problems;
  assert.deepEqual(viaConfig.map(strip), rows.map(strip));
  assert.deepEqual((await callTool({}, 'lint', { doc })).structuredContent.problems, []);
});
