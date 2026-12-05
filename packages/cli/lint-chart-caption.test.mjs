// SPDX-License-Identifier: Apache-2.0
// lint's chart-caption: a chart, bar-chart or diagram with no caption (its own or its figure's), a chart of two
// series or more with an unlabelled series, and a line or bars chart with no axis labels, off until
// lint.chartCaption, on under the strict profile, not fixed by lint --fix, and the same rows from MCP lint.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-chart-caption-')));
fs.mkdirSync(path.join(tmp, '.git'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const on = (blocks) => lint(blocks, String, { chartCaption: true }).filter((p) => p.rule === 'chart-caption');
const axes = { xLabels: ['Mon', 'Tue', 'Wed'] };
const high = { label: 'High water', points: [5.1, 5.4, 5.2] };
const chart = (fields) => ({ type: 'chart', kind: 'line', caption: 'Water at the harbour, in metres', axes, series: [high], ...fields });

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
  assert.deepEqual(on([chart({ caption: '  ' })]), [{ rule: 'chart-caption', path: '/blocks/0', message: 'the line chart has no caption, so readers and screen readers are left to guess what it shows; give it a caption that says so' }]);
  assert.deepEqual(on([chart({ series: [high, { points: [0.6, 0.4, 0.5] }] })]), [{ rule: 'chart-caption', path: '/blocks/0', message: 'series 2 of 2 has no label, so the legend names it by number; give each series a label' }]);
  assert.match(on([chart({ series: [{ points: [1] }, { label: '' }, high] })])[0].message, /^series 1 and 2 of 3 have no label/);
  assert.deepEqual(on([chart({ axes: undefined })]), [{ rule: 'chart-caption', path: '/blocks/0', message: 'the line chart has no axis labels, so its numbers measure nothing named; give it axes.xLabels or axes.xTitle' }]);
  assert.match(on([chart({ kind: 'bars', axes: { min: 0 } })])[0].message, /^the bar chart has no axis labels/);
});

test('a captioned single-series chart with axis labels is fine; a figure\'s caption counts; an axis title does too', () => {
  assert.deepEqual(on([chart()]), []);
  assert.deepEqual(on([chart({ series: [{ points: [1, 2, 3] }] })]), [], 'one series needs no name');
  assert.deepEqual(on([chart({ axes: { xTitle: 'Day' } })]), []);
  assert.deepEqual(on([{ type: 'figure', caption: 'Figure 1: water at the harbour', child: chart({ caption: undefined }) }]), []);
  assert.deepEqual(on([chart({ kind: 'pie', axes: undefined })]), [], 'a kind with no axes needs no axis labels');
});

test('a diagram with no caption gives chart-caption, as does a bar-chart outside a captioned figure', () => {
  assert.deepEqual(on([{ type: 'diagram', source: 'graph TD; A-->B' }]), [{ rule: 'chart-caption', path: '/blocks/0', message: 'the diagram has no caption, so readers and screen readers are left to guess what it shows; give it a caption that says so' }]);
  assert.deepEqual(on([{ type: 'diagram', source: 'graph TD; A-->B', caption: 'How a doc is built' }]), []);
  const bars = { type: 'bar-chart', bars: [{ label: 'Open', value: 3 }] };
  assert.match(on([bars])[0].message, /^the bar chart has no caption.*put it in a figure with a caption/);
  assert.deepEqual(on([{ type: 'figure', caption: 'Open tasks by status', child: bars }]), []);
  assert.deepEqual(on([{ type: 'figure', caption: '', child: bars }]).map((p) => p.path), ['/blocks/0/child']);
});

test('off until lint.chartCaption; the strict profile turns it on; lint --fix leaves it; MCP lint gives the same rows', async () => {
  const doc = JSON.parse(JSON.stringify({ blocks: [{ type: 'heading', level: 1, content: [{ type: 'text', value: 'Harbour guide' }] }, chart({ caption: undefined })] }));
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
  assert.deepEqual(rows.map((p) => [p.rule, p.path]), [['chart-caption', '/blocks/1']]);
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
