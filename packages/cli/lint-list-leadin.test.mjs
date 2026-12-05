// SPDX-License-Identifier: Apache-2.0
// lint's list-lead-in: a list, checklist or table straight after a heading or another list or table, with no
// sentence that says what it lists, off until lint.listLeadIn; steps, contents, lists in a callout, the doc's
// first block and meta.kind reference or glossary docs left alone; not fixed; the same rows from MCP lint.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-list-leadin-')));
fs.mkdirSync(path.join(tmp, '.git'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const text = (value) => ({ type: 'text', value });
const h = (level, words) => ({ type: 'heading', level, content: [text(words)] });
const para = (words) => ({ type: 'paragraph', content: words === '' ? [] : [text(words)] });
const list = (extra = {}) => ({ type: 'list', items: [[text('Check the tide tables.')], [text('Pack a life jacket.')]], ...extra });
const table = { type: 'table', head: ['Tide', 'Time'], rows: [['High', '06:12'], ['Low', '12:30']] };
const lead = 'You need the following:';
const on = (blocks, meta) => lint(blocks, String, { listLeadIn: true, meta }).filter((p) => p.rule === 'list-lead-in');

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

test('a heading followed directly by a list is flagged; with a sentence between it is not; an empty paragraph is no sentence', () => {
  assert.deepEqual(on([h(2, 'Before you sail'), list()]), [{ rule: 'list-lead-in', path: '/blocks/1', message: 'the bullet list comes straight after the heading "Before you sail"; write a sentence before it that says what it lists' }]);
  assert.deepEqual(on([h(2, 'Before you sail'), para(lead), list()]), []);
  assert.deepEqual(on([h(2, 'Before you sail'), para(''), list({ task: true })]).map((p) => p.message), ['the checklist comes straight after the heading "Before you sail"; write a sentence before it that says what it lists']);
  assert.deepEqual(on([h(2, 'Tides'), table]).map((p) => p.path), ['/blocks/1'], 'a table after a heading too');
});

test('a table right after a list is flagged, and a list right after a table', () => {
  assert.deepEqual(on([h(2, 'Tides'), para(lead), list(), table]), [{ rule: 'list-lead-in', path: '/blocks/3', message: 'the table comes straight after a bullet list; write a sentence between them that says what this one lists' }]);
  assert.deepEqual(on([para(lead), table, list({ ordered: true })]).map((p) => p.message), ['the numbered list comes straight after a table; write a sentence between them that says what this one lists']);
  assert.deepEqual(on([para(lead), list(), para('The times are local:'), table]), []);
});

test('a steps block or contents after a heading is not flagged, nor a list in a callout or the doc\'s first block', () => {
  const steps = { type: 'steps', items: [{ title: 'Check the tide tables', blocks: [list()] }] };
  assert.deepEqual(on([h(2, 'Before you sail'), steps]), []);
  assert.deepEqual(on([h(2, 'Contents'), { type: 'toc', items: [] }]), []);
  const callout = { type: 'callout', tone: 'note', slots: { body: [h(3, 'Pack'), list()] } };
  assert.deepEqual(on([h(2, 'Before you sail'), para(lead), callout]), []);
  assert.deepEqual(on([list(), para(lead)]), [], 'the first block, with no heading');
  assert.deepEqual(on([{ type: 'list', items: [[text('Pack.')], [text('Sail.')]], ordered: false }, h(2, 'Gear'), para(lead), list()]), []);
});

test('a doc of meta.kind reference or glossary is exempt', () => {
  const blocks = [h(2, 'Terms'), list()];
  assert.deepEqual(on(blocks, { kind: 'reference' }), []);
  assert.deepEqual(on(blocks, { kind: 'glossary' }), []);
  assert.equal(on(blocks, { kind: 'guide' }).length, 1);
});

test('off by default and until lint.listLeadIn; severity applies; lint --fix leaves it; MCP lint matches', async () => {
  const doc = { blocks: [h(1, 'Harbour guide'), para('Read this before you leave the harbour.'), h(2, 'Before you sail'), list()] };
  assert.deepEqual(lint(doc.blocks, String).filter((p) => p.rule === 'list-lead-in'), []);
  assert.equal(LINT_FIXABLE.has('list-lead-in'), false);
  const dir = path.join(tmp, 'on');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
  const plain = await call(['lint', '--json', 'doc.json'], dir);
  assert.deepEqual(JSON.parse(plain.stdout), [], plain.stderr);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { listLeadIn: true } }));
  const set = await call(['lint', '--json', 'doc.json'], dir);
  assert.equal(set.status, 1, set.stderr);
  const rows = JSON.parse(set.stdout);
  assert.deepEqual(rows.map((p) => [p.rule, p.path]), [['list-lead-in', '/blocks/3']]);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { listLeadIn: true, severity: { 'list-lead-in': 'error' } } }));
  assert.equal(JSON.parse((await call(['lint', '--json', 'doc.json'], dir)).stdout)[0].severity, 'error', 'lint.severity applies');
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { listLeadIn: 'yes' } }));
  assert.match((await call(['lint', 'doc.json'], dir)).stderr, /"lint\.listLeadIn" must be true or false/);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { listLeadIn: true } }));
  assert.equal((await call(['lint', '--fix', 'doc.json'], dir)).status, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8')), doc, 'lint --fix writes no sentence');

  const strip = (p) => ({ rule: p.rule, path: p.path, message: p.message });
  const viaConfig = (await callTool({}, 'lint', { doc, config: { lint: { listLeadIn: true } } })).structuredContent.problems;
  assert.deepEqual(viaConfig.map(strip), rows.map(strip));
  assert.deepEqual((await callTool({}, 'lint', { doc })).structuredContent.problems, []);
});
