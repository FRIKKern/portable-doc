// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's lint.severity: a rule's problems an error, a warning or off, carried by lint and
// check in every output form, and check --fail-on error failing on errors alone. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';

/** A temp git root holding portable-doc.json with `lint` and docs/a.json. */
function repo(lint) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-severity-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint }));
  return dir;
}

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

const SEVERITY = { 'long-sentence': 'warning', 'heading-jump': 'error' };
const heading = (level, text) => ({ type: 'heading', level, text });
// 40 words in one sentence: long-sentence, over the default 35.
const LONG = 'Boats leave the harbour on the morning tide and sail past the lighthouse toward the outer banks where the cod run thick in early spring while gulls follow each hull home again before dark falls over quiet water near town.';
const doc = (jumpLevel) => ({ title: 'Harbour', blocks: [heading(2, 'Tides'), heading(jumpLevel, 'Spring tides'), { type: 'paragraph', text: LONG }] });
const write = (dir, jumpLevel) => fs.writeFileSync(path.join(dir, 'docs/a.json'), JSON.stringify(doc(jumpLevel)));

test('lint prints one error and one warning, in text, --json and --format compact', async () => {
  const dir = repo({ severity: SEVERITY });
  write(dir, 4);
  let r = await call(dir, ['lint', 'docs/a.json']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^docs\/a\.json: heading-jump \(error\) at \/blocks\/1: /m);
  assert.match(r.stdout, /^docs\/a\.json: long-sentence \(warning\) at \/blocks\/2: /m);
  assert.equal(r.stdout.trim().split('\n').length, 2, r.stdout);
  r = await call(dir, ['lint', 'docs/a.json', '--json']);
  assert.deepEqual(JSON.parse(r.stdout).map((p) => [p.rule, p.severity]), [['heading-jump', 'error'], ['long-sentence', 'warning']]);
  r = await call(dir, ['lint', 'docs/a.json', '--format', 'compact']);
  assert.match(r.stdout, /: error lint\/heading-jump: /);
  assert.match(r.stdout, /: warning lint\/long-sentence: /);
  // Without the config, rows are as before: no severity field and no mark in the line.
  r = await call(dir, ['lint', 'docs/a.json', '--json', '--no-config']);
  assert.ok(JSON.parse(r.stdout).every((p) => !Object.hasOwn(p, 'severity')), r.stdout);
});

test('check --fail-on error exits 1 only for the jump, and 0 once it is fixed despite the warning', async () => {
  const dir = repo({ severity: SEVERITY });
  write(dir, 4);
  let r = await call(dir, ['check', 'docs', '--fail-on', 'error']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^docs\/a\.json: lint heading-jump \(error\) at \/blocks\/1: /m);
  assert.match(r.stdout, /^docs\/a\.json: lint long-sentence \(warning\) at \/blocks\/2: /m);
  r = await call(dir, ['check', 'docs', '--json']);
  assert.deepEqual(JSON.parse(r.stdout).map((p) => [p.rule, p.severity]), [['heading-jump', 'error'], ['long-sentence', 'warning']]);
  write(dir, 3);
  r = await call(dir, ['check', 'docs', '--fail-on', 'error']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /lint long-sentence \(warning\)/);
  // The default, --fail-on warning, fails on the warning as before.
  assert.equal((await call(dir, ['check', 'docs'])).status, 1);
  assert.equal((await call(dir, ['check', 'docs', '--fail-on', 'warning'])).status, 1);
  assert.equal((await call(dir, ['check', 'docs', '--fail-on', 'notice'])).status, 2);
});

test('--sarif levels, --github annotations and --gitlab severities follow lint.severity', async () => {
  const dir = repo({ severity: SEVERITY });
  write(dir, 4);
  const sarif = JSON.parse((await call(dir, ['check', 'docs', '--sarif'])).stdout);
  assert.deepEqual(sarif.runs[0].results.map((x) => [x.ruleId, x.level]), [['lint/heading-jump', 'error'], ['lint/long-sentence', 'warning']]);
  const github = (await call(dir, ['check', 'docs', '--github'])).stdout;
  assert.match(github, /^::error file=docs\/a\.json,title=lint heading-jump::/m);
  assert.match(github, /^::warning file=docs\/a\.json,title=lint long-sentence::/m);
  const gitlab = JSON.parse((await call(dir, ['check', 'docs', '--gitlab'])).stdout);
  assert.deepEqual(gitlab.map((i) => [i.check_name, i.severity]), [['lint/heading-jump', 'major'], ['lint/long-sentence', 'minor']]);
});

test('a rule set off is left out; an unknown severity value or rule is a config error', async () => {
  let dir = repo({ severity: { 'long-sentence': 'off', 'heading-jump': 'error' } });
  write(dir, 4);
  const r = await call(dir, ['check', 'docs', '--json']);
  assert.deepEqual(JSON.parse(r.stdout).map((p) => p.rule), ['heading-jump']);
  for (const [severity, said] of [
    [{ 'heading-jump': 'fatal' }, /portable-doc\.json: "lint\.severity\.heading-jump" must be "error", "warning" or "off"/],
    [{ 'heading-jmp': 'error' }, /portable-doc\.json: unknown rule "heading-jmp" in lint\.severity/],
    [['heading-jump'], /portable-doc\.json: "lint\.severity" must be an object/],
  ]) {
    dir = repo({ severity });
    write(dir, 4);
    for (const command of ['check', 'lint']) {
      const bad = await call(dir, [command, 'docs/a.json']);
      assert.equal(bad.status, 2, `${command} ${JSON.stringify(severity)}`);
      assert.match(bad.stderr, said);
    }
  }
});

test('MCP lint and check give each row its severity from the config they take', async () => {
  const config = { lint: { severity: SEVERITY } };
  const lint = (await callTool({}, 'lint', { doc: doc(4), config })).structuredContent;
  assert.deepEqual(lint.problems.map((p) => [p.rule, p.severity]), [['heading-jump', 'error'], ['long-sentence', 'warning']]);
  const check = (await callTool({}, 'check', { doc: doc(4), config })).structuredContent;
  assert.deepEqual(check.problems.map((p) => [p.check, p.rule, p.severity]), [['lint', 'heading-jump', 'error'], ['lint', 'long-sentence', 'warning']]);
  const off = (await callTool({}, 'lint', { doc: doc(4), config: { lint: { severity: { 'heading-jump': 'off' } } } })).structuredContent;
  assert.deepEqual(off.problems.map((p) => [p.rule, p.severity]), [['long-sentence', 'warning']]);
});
