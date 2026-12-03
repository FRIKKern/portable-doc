// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's lint.severity: each rule error, warning or off; lint and check name each
// problem's severity in every output, and check --fail-on error fails on the errors alone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';

const text = (value) => [{ type: 'text', value }];
const sentence = `The boats ${Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ')} leave.`;
const jumpy = {
  blocks: [
    { type: 'heading', level: 2, content: text('Tides') },
    { type: 'heading', level: 4, content: text('Spring tides') },
    { type: 'paragraph', content: text(sentence) },
  ],
};
const fixed = { blocks: [jumpy.blocks[0], { ...jumpy.blocks[1], level: 3 }, jumpy.blocks[2]] };
const severity = { 'long-sentence': 'warning', 'heading-jump': 'error' };

/** A temp git root holding doc.json (`doc`) and portable-doc.json (`config`). */
function repo(doc, config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-severity-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return dir;
}

async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true, env: {} };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

test('lint and check name each problem\'s severity: one error, one warning', async () => {
  const dir = repo(jumpy, { lint: { severity } });
  const lint = await call(dir, ['lint', 'doc.json']);
  assert.equal(lint.status, 1, lint.stderr);
  assert.match(lint.stdout, /^doc\.json: heading-jump \(error\) at \/blocks\/1: /m);
  assert.match(lint.stdout, /^doc\.json: long-sentence \(warning\) at \/blocks\/2: /m);
  const json = JSON.parse((await call(dir, ['lint', 'doc.json', '--json'])).stdout);
  assert.deepEqual(json.map((p) => [p.rule, p.severity]), [['heading-jump', 'error'], ['long-sentence', 'warning']]);
  const check = await call(dir, ['check', 'doc.json']);
  assert.equal(check.status, 1, check.stderr);
  assert.match(check.stdout, /doc\.json: lint heading-jump \(error\) at \/blocks\/1: /);
  assert.match(check.stdout, /doc\.json: lint long-sentence \(warning\) at \/blocks\/2: /);
  const rows = JSON.parse((await call(dir, ['check', 'doc.json', '--json'])).stdout);
  assert.deepEqual(rows.map((p) => [p.rule, p.severity]), [['heading-jump', 'error'], ['long-sentence', 'warning']]);
  const github = (await call(dir, ['check', 'doc.json', '--github'])).stdout;
  assert.match(github, /^::error file=doc\.json,title=lint heading-jump::/m);
  assert.match(github, /^::warning file=doc\.json,title=lint long-sentence::/m);
  const compact = (await call(dir, ['check', 'doc.json', '--format', 'compact'])).stdout;
  assert.match(compact, /: error lint\/heading-jump: /);
  assert.match(compact, /: warning lint\/long-sentence: /);
});

test('check --sarif gives each lint result the level its severity sets', async () => {
  const sarif = JSON.parse((await call(repo(jumpy, { lint: { severity } }), ['check', 'doc.json', '--sarif'])).stdout);
  assert.deepEqual(sarif.runs[0].results.map((r) => [r.ruleId, r.level]), [['lint/heading-jump', 'error'], ['lint/long-sentence', 'warning']]);
});

test('check --fail-on error fails on the jump alone, and passes once it is fixed despite the warning', async () => {
  const failing = await call(repo(jumpy, { lint: { severity } }), ['check', 'doc.json', '--fail-on', 'error']);
  assert.equal(failing.status, 1, failing.stdout + failing.stderr);
  const passing = await call(repo(fixed, { lint: { severity } }), ['check', 'doc.json', '--fail-on', 'error']);
  assert.equal(passing.status, 0, passing.stdout + passing.stderr);
  assert.match(passing.stdout, /lint long-sentence \(warning\)/);
  // The default, warning, fails on any problem, as check always has.
  assert.equal((await call(repo(fixed, { lint: { severity } }), ['check', 'doc.json'])).status, 1);
  // Without lint.severity every lint rule is a warning, so --fail-on error passes the jump too.
  assert.equal((await call(repo(jumpy, {}), ['check', 'doc.json', '--fail-on', 'error'])).status, 0);
  const wrong = await call(repo(jumpy, {}), ['check', 'doc.json', '--fail-on', 'fatal']);
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /--fail-on takes error or warning, not fatal/);
});

test('off leaves a rule out; an unknown severity value or rule is a config error', async () => {
  const off = await call(repo(jumpy, { lint: { severity: { 'heading-jump': 'off' } } }), ['lint', 'doc.json']);
  assert.doesNotMatch(off.stdout, /heading-jump/);
  assert.match(off.stdout, /long-sentence \(warning\)/);
  const bad = await call(repo(jumpy, { lint: { severity: { 'heading-jump': 'fatal' } } }), ['check', 'doc.json']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /portable-doc\.json: "lint\.severity\.heading-jump" must be "error", "warning" or "off"/);
  const unknown = await call(repo(jumpy, { lint: { severity: { 'heading-jumps': 'error' } } }), ['lint', 'doc.json']);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown rule "heading-jumps" in lint\.severity/);
});

test('MCP lint and check give each lint row the severity their config sets', async () => {
  const config = { lint: { severity } };
  const { problems } = (await callTool({}, 'lint', { doc: jumpy, config })).structuredContent;
  assert.deepEqual(problems.map((p) => [p.rule, p.severity]), [['heading-jump', 'error'], ['long-sentence', 'warning']]);
  const checked = (await callTool({}, 'check', { doc: jumpy, config })).structuredContent;
  assert.deepEqual(checked.problems.map((p) => [p.rule, p.severity]), [['heading-jump', 'error'], ['long-sentence', 'warning']]);
  const plain = (await callTool({}, 'lint', { doc: jumpy })).structuredContent;
  assert.ok(plain.problems.every((p) => !('severity' in p)), 'no config, no severity');
});
