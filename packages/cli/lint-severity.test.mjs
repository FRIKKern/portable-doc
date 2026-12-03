// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's lint.severity: a rule to error, warning or off. lint and check show each problem's
// severity in every output, and check --fail-on error fails only on errors.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';

const text = (value) => [{ type: 'text', value }];
const heading = (level, value) => ({ type: 'heading', level, content: text(value) });
const long = { type: 'paragraph', content: text(`${Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ')}.`) };
const jumpy = { blocks: [heading(1, 'Tides'), heading(3, 'Spring tides'), long] };
const fixed = { blocks: [heading(1, 'Tides'), heading(2, 'Spring tides'), long] };
const severity = { 'long-sentence': 'warning', 'heading-jump': 'error' };

/** A temp folder, a git root, holding portable-doc.json with `lint` and guide.json as `doc`. */
function folder(doc, lint = { severity }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-severity-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint }));
  fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify(doc));
  return dir;
}

/** main(args) run in `dir`, as { status, stdout, stderr }. */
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

test('lint prints the jump as an error and the long sentence as a warning', async () => {
  const dir = folder(jumpy);
  const r = await call(dir, ['lint', 'guide.json']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^guide\.json: error heading-jump at \/blocks\/1: /m);
  assert.match(r.stdout, /^guide\.json: warning long-sentence at \/blocks\/2: /m);
  const json = await call(dir, ['lint', 'guide.json', '--json']);
  assert.deepEqual(JSON.parse(json.stdout).map((p) => [p.rule, p.severity]), [['heading-jump', 'error'], ['long-sentence', 'warning']]);
  const compact = await call(dir, ['lint', 'guide.json', '--format', 'compact']);
  assert.match(compact.stdout, /: error lint\/heading-jump: /);
  assert.match(compact.stdout, /: warning lint\/long-sentence: /);
});

test('check --fail-on error exits 1 only because of the jump, and 0 once it is fixed despite the warning', async () => {
  const dir = folder(jumpy);
  const both = await call(dir, ['check', 'guide.json', '--fail-on', 'error']);
  assert.equal(both.status, 1, both.stderr);
  assert.match(both.stdout, /^guide\.json: error lint heading-jump at \/blocks\/1: /m);
  assert.match(both.stdout, /^guide\.json: warning lint long-sentence at \/blocks\/2: /m);
  fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify(fixed));
  const warned = await call(dir, ['check', 'guide.json', '--fail-on', 'error']);
  assert.equal(warned.status, 0, warned.stdout + warned.stderr);
  assert.match(warned.stdout, /warning lint long-sentence/);
  assert.match(warned.stdout, /^lint: 1 problem$/m);
  // warning, the default, fails on any problem, as before.
  assert.equal((await call(dir, ['check', 'guide.json'])).status, 1);
  assert.equal((await call(dir, ['check', 'guide.json', '--fail-on', 'warning'])).status, 1);
  const bad = await call(dir, ['check', 'guide.json', '--fail-on', 'notice']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--fail-on takes error or warning, not notice/);
});

test('check --sarif, --json, --github and --format compact carry each problem\'s severity', async () => {
  const dir = folder(jumpy);
  const sarif = JSON.parse((await call(dir, ['check', 'guide.json', '--sarif'])).stdout);
  assert.deepEqual(sarif.runs[0].results.map((r) => [r.ruleId, r.level]), [['lint/heading-jump', 'error'], ['lint/long-sentence', 'warning']]);
  const json = JSON.parse((await call(dir, ['check', 'guide.json', '--json'])).stdout);
  assert.deepEqual(json.map((p) => [p.rule, p.severity]), [['heading-jump', 'error'], ['long-sentence', 'warning']]);
  const github = (await call(dir, ['check', 'guide.json', '--github'])).stdout;
  assert.match(github, /^::error file=guide\.json,title=lint heading-jump::/m);
  assert.match(github, /^::warning file=guide\.json,title=lint long-sentence::/m);
  const compact = (await call(dir, ['check', 'guide.json', '--format', 'compact'])).stdout;
  assert.match(compact, /: error lint\/heading-jump: /);
});

test('a rule set to off is left out, as --ignore leaves it out', async () => {
  const dir = folder(jumpy, { severity: { 'long-sentence': 'off' } });
  const r = await call(dir, ['check', 'guide.json', '--json']);
  assert.deepEqual(JSON.parse(r.stdout).map((p) => p.rule), ['heading-jump']);
  assert.equal(JSON.parse(r.stdout)[0].severity, undefined, 'a rule not listed keeps no severity field');
});

test('an unknown severity value or rule in lint.severity is a config error', async () => {
  for (const [given, message] of [
    [{ 'heading-jump': 'fatal' }, /"lint\.severity\.heading-jump" must be "error", "warning", "off"/],
    [{ 'heading-jmp': 'error' }, /unknown rule "heading-jmp" in lint\.severity/],
    [['heading-jump'], /"lint\.severity" must be an object/],
  ]) {
    const r = await call(folder(jumpy, { severity: given }), ['check', 'guide.json']);
    assert.equal(r.status, 2, JSON.stringify(given));
    assert.match(r.stderr, message);
  }
});

const tool = async (name, args) => (await callTool({}, name, args)).structuredContent;

test('MCP lint and check give each row the severity their config sets', async () => {
  const config = { lint: { severity: { ...severity, 'image-alt': 'off' } } };
  const lint = await tool('lint', { doc: jumpy, config });
  assert.deepEqual(lint.problems.map((p) => [p.rule, p.severity]), [['heading-jump', 'error'], ['long-sentence', 'warning']]);
  const check = await tool('check', { doc: jumpy, config });
  assert.deepEqual(check.problems.map((p) => [p.check, p.rule, p.severity]), [['lint', 'heading-jump', 'error'], ['lint', 'long-sentence', 'warning']]);
  const plain = await tool('check', { doc: jumpy });
  assert.deepEqual(plain.problems.map((p) => [p.rule, p.severity]), [['heading-jump', 'warning'], ['long-sentence', 'warning']]);
});
