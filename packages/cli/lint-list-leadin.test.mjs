// SPDX-License-Identifier: Apache-2.0
// lint's list-lead-in: a list, checklist or table straight after its heading, or straight after another list or
// table, off until lint.listLeadIn, not fixed by lint --fix, lint.severity applying, and the same rows from MCP lint.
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

const on = (blocks, meta) => lint(blocks, String, { listLeadIn: true, meta }).filter((p) => p.rule === 'list-lead-in');
const text = (value) => ({ type: 'text', value });
const heading = (words) => ({ type: 'heading', level: 2, content: [text(words)] });
const para = (words) => ({ type: 'paragraph', content: [text(words)] });
const list = (fields) => ({ type: 'list', items: [[text('A tide table')], [text('A life jacket')]], ...fields });
const table = { type: 'table', head: ['Tide', 'Time'], rows: [['High', '06:12'], ['Low', '12:30']] };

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

test('a list, checklist or table straight after its heading gives list-lead-in; with a sentence between it does not', () => {
  assert.deepEqual(on([heading('What to bring'), list()]), [
    { rule: 'list-lead-in', path: '/blocks/1', message: 'the bullet list comes straight after its heading, so readers and screen readers meet it with nothing to say what it is; write a sentence before it, such as "You need the following:"' },
  ]);
  assert.match(on([heading('Before you sail'), list({ task: true })])[0].message, /^the checklist comes straight after its heading/);
  assert.match(on([heading('Steps'), list({ ordered: true })])[0].message, /^the numbered list comes/);
  assert.match(on([heading('Tides'), table])[0].message, /^the table comes straight after its heading/);
  assert.deepEqual(on([heading('What to bring'), para('Bring these on every trip:'), list()]), []);
});

test('a table straight after a list gives list-lead-in; a doc that opens with a list does not', () => {
  assert.deepEqual(on([heading('Tides'), para('Read these first:'), list(), table]), [
    { rule: 'list-lead-in', path: '/blocks/3', message: 'the table comes straight after a bullet list, with no sentence between, so readers cannot tell where one ends or what the next is; write a sentence before it' },
  ]);
  assert.deepEqual(on([list(), para('Each is on the harbour office wall.')]), [], "the doc's first block, with no heading");
});

test('steps and contents blocks, lists in a callout and reference or glossary docs are left alone', () => {
  assert.deepEqual(on([heading('Launching'), { type: 'steps', steps: [{ title: 'Check the tide' }, { title: 'Untie the boat' }] }]), []);
  assert.deepEqual(on([heading('On this page'), { type: 'toc' }]), []);
  assert.deepEqual(on([heading('Safety'), para('Mind the weather.'), { type: 'callout', tone: 'note', slots: { body: [heading('Kit'), list()] } }]), []);
  assert.deepEqual(on([heading('Ports'), table], { kind: 'reference' }), []);
  assert.deepEqual(on([heading('Terms'), list()], { kind: 'glossary' }), []);
  assert.equal(on([heading('Ports'), table], { kind: 'guide' }).length, 1);
});

test('off until lint.listLeadIn; lint --fix leaves it; lint.severity applies; MCP lint gives the same rows', async () => {
  const doc = { blocks: [heading('What to bring'), list()] };
  assert.deepEqual(lint(structuredClone(doc.blocks), String).filter((p) => p.rule === 'list-lead-in'), []);
  assert.equal(LINT_FIXABLE.has('list-lead-in'), false);
  const dir = path.join(tmp, 'doc');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
  const plain = await call(['lint', '--json', 'doc.json'], dir);
  assert.deepEqual(JSON.parse(plain.stdout), [], plain.stderr);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { listLeadIn: true } }));
  const set = await call(['lint', '--json', 'doc.json'], dir);
  assert.equal(set.status, 1, set.stderr);
  const rows = JSON.parse(set.stdout);
  assert.deepEqual(rows.map((p) => [p.rule, p.path]), [['list-lead-in', '/blocks/1']]);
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
