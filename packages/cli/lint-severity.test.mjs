// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's lint.severity: each rule is an error, a warning or off; lint and check name each
// problem's severity in every output, check --fail-on error fails only on errors, and MCP lint and
// check give the same severity from their config. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';

// Each call runs the CLI from a temp folder with a .git in it, so the config search stops there.
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, env: {} };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const text = (value) => [{ type: 'text', value }];
const heading = (level, words) => ({ type: 'heading', level, content: text(words) });
// 40 words in one sentence: over long-sentence's 35.
const LONG = `The boats ${Array.from({ length: 19 }, () => 'leave the').join(' ')} harbour.`;
const doc = (level) => ({ title: 'Harbour', blocks: [heading(2, 'Tides'), heading(level, 'Spring tides'), { type: 'paragraph', content: text(LONG) }] });
const SEVERITY = { 'long-sentence': 'warning', 'heading-jump': 'error' };

/** A temp git root holding guide.json (`level` its second heading's) and a portable-doc.json of `config`. */
function repo(level, config = { lint: { severity: SEVERITY } }) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-severity-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify(doc(level)));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return dir;
}

test('lint names one error and one warning, in text, --json and --format compact', async () => {
  const dir = repo(4);
  const lines = (await call(dir, ['lint', 'guide.json'])).stdout.trim().split('\n');
  assert.equal(lines.length, 2, lines.join('\n'));
  assert.match(lines.find((l) => l.includes('heading-jump')), /^guide\.json: heading-jump \(error\) at \/blocks\/1: /);
  assert.match(lines.find((l) => l.includes('long-sentence')), /^guide\.json: long-sentence \(warning\) at \/blocks\/2: /);
  const json = await call(dir, ['lint', 'guide.json', '--json']);
  assert.equal(json.status, 1);
  assert.deepEqual(JSON.parse(json.stdout).map((p) => [p.rule, p.severity]), [['heading-jump', 'error'], ['long-sentence', 'warning']]);
  const compact = (await call(dir, ['lint', 'guide.json', '--format', 'compact'])).stdout;
  assert.match(compact, / error lint\/heading-jump: /);
  assert.match(compact, / warning lint\/long-sentence: /);
});

test('check --fail-on error exits 1 only for the jump; fixed, it exits 0 despite the warning', async () => {
  const jumped = repo(4);
  const failing = await call(jumped, ['check', 'guide.json', '--fail-on', 'error']);
  assert.equal(failing.status, 1, failing.stderr);
  assert.match(failing.stdout, /guide\.json: lint heading-jump \(error\) at \/blocks\/1: /);
  const fixed = repo(3);
  const passing = await call(fixed, ['check', 'guide.json', '--fail-on', 'error']);
  assert.equal(passing.status, 0, passing.stdout);
  assert.match(passing.stdout, /guide\.json: lint long-sentence \(warning\) at \/blocks\/2: /);
  // The default, --fail-on warning, fails on the warning as before.
  assert.equal((await call(fixed, ['check', 'guide.json'])).status, 1);
  assert.equal((await call(fixed, ['check', 'guide.json', '--fail-on', 'warning'])).status, 1);
  assert.equal((await call(fixed, ['check', 'guide.json', '--fail-on', 'info'])).status, 2);
});

test('--sarif levels, --github annotations and --json rows carry each severity', async () => {
  const dir = repo(4);
  const sarif = JSON.parse((await call(dir, ['check', 'guide.json', '--sarif'])).stdout);
  const levels = Object.fromEntries(sarif.runs[0].results.map((r) => [r.ruleId, r.level]));
  assert.deepEqual(levels, { 'lint/heading-jump': 'error', 'lint/long-sentence': 'warning' });
  const github = (await call(dir, ['check', 'guide.json', '--github'])).stdout;
  assert.match(github, /^::error file=guide\.json,title=lint heading-jump::/m);
  assert.match(github, /^::warning file=guide\.json,title=lint long-sentence::/m);
  const rows = JSON.parse((await call(dir, ['check', 'guide.json', '--json'])).stdout);
  assert.deepEqual(rows.map((p) => [p.rule, p.severity]), [['heading-jump', 'error'], ['long-sentence', 'warning']]);
});

test('off leaves a rule out; with no lint.severity the rows are as before', async () => {
  const off = repo(4, { lint: { severity: { 'heading-jump': 'off' } } });
  assert.deepEqual(JSON.parse((await call(off, ['lint', 'guide.json', '--json'])).stdout).map((p) => [p.rule, p.severity]), [['long-sentence', 'warning']]);
  const plain = repo(4, {});
  const rows = JSON.parse((await call(plain, ['check', 'guide.json', '--json'])).stdout);
  assert.ok(rows.length === 2 && rows.every((p) => !('severity' in p)), JSON.stringify(rows));
});

test('an unknown severity value or rule is a config error', async () => {
  for (const [severity, said] of [
    [{ 'heading-jump': 'fatal' }, /"lint\.severity\.heading-jump" must be "error", "warning", "off"/],
    [{ 'heading-jmp': 'error' }, /unknown rule "heading-jmp" in lint\.severity/],
    [['heading-jump'], /"lint\.severity" must be an object/],
  ]) {
    const r = await call(repo(4, { lint: { severity } }), ['check', 'guide.json']);
    assert.equal(r.status, 2, JSON.stringify(severity));
    assert.match(r.stderr, said);
  }
});

test('MCP lint and check give each lint row the severity their config sets', async () => {
  const config = { lint: { severity: SEVERITY } };
  const lint = (await callTool({}, 'lint', { doc: doc(4), config })).structuredContent;
  assert.deepEqual(lint.problems.map((p) => [p.rule, p.severity]), [['heading-jump', 'error'], ['long-sentence', 'warning']]);
  const check = (await callTool({}, 'check', { doc: doc(4), config })).structuredContent;
  assert.deepEqual(check.problems.filter((p) => p.check === 'lint').map((p) => [p.rule, p.severity]), [['heading-jump', 'error'], ['long-sentence', 'warning']]);
});
