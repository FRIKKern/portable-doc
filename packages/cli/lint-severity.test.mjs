// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's lint.severity: each rule error, warning or off. lint and check print each problem
// with its severity in every form, check --fail-on error fails only on errors, a wrong value is a
// config error, and MCP lint and check give the same severity from their config. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';

const text = (value) => [{ type: 'text', value }];
// One sentence of 40 words: long-sentence flags it at the default 35, long-paragraph does not.
const SENTENCE = `${Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ')}.`;
/** A doc whose second heading is h3 after h1 (a heading jump) unless `level` says otherwise, and one long sentence. */
const docOf = (level = 3) => ({
  title: 'Harbour',
  blocks: [
    { type: 'heading', level: 1, content: text('Harbour') },
    { type: 'heading', level, content: text('Tides') },
    { type: 'paragraph', content: text(SENTENCE) },
  ],
});
const SEVERITY = { lint: { severity: { 'long-sentence': 'warning', 'heading-jump': 'error' } } };

/** A temp git root holding docs/a.json (`doc`) and `config` as portable-doc.json. */
function repo(doc, config = SEVERITY) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-severity-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'docs/a.json'), JSON.stringify(doc, null, 2));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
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

test('lint prints one error and one warning, in the text, --json and --format compact', async () => {
  const dir = repo(docOf());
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
});

test('check --fail-on error exits 1 only for the jump; with it fixed, 0 despite the warning', async () => {
  const dir = repo(docOf());
  let r = await call(dir, ['check', 'docs', '--fail-on', 'error']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^docs\/a\.json: lint heading-jump \(error\) at \/blocks\/1: /m);
  assert.match(r.stdout, /^docs\/a\.json: lint long-sentence \(warning\) at \/blocks\/2: /m);
  r = await call(dir, ['check', 'docs', '--json', '--fail-on', 'error']);
  assert.deepEqual(JSON.parse(r.stdout).map((p) => [p.rule, p.severity]), [['heading-jump', 'error'], ['long-sentence', 'warning']]);

  const fixed = repo(docOf(2));
  r = await call(fixed, ['check', 'docs', '--fail-on', 'error']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /lint long-sentence \(warning\)/, 'the warning is still printed');
  // The default, --fail-on warning, fails on any problem, as before.
  assert.equal((await call(fixed, ['check', 'docs'])).status, 1);
  assert.equal((await call(fixed, ['check', 'docs', '--fail-on', 'warning'])).status, 1);
  r = await call(fixed, ['check', 'docs', '--fail-on', 'notice']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--fail-on takes error or warning/);
});

test('--sarif levels, --github annotations and --gitlab severities follow lint.severity', async () => {
  const dir = repo(docOf());
  let r = await call(dir, ['check', 'docs', '--sarif']);
  const levels = Object.fromEntries(JSON.parse(r.stdout).runs[0].results.map((x) => [x.ruleId, x.level]));
  assert.deepEqual(levels, { 'lint/heading-jump': 'error', 'lint/long-sentence': 'warning' });
  r = await call(dir, ['check', 'docs', '--github']);
  assert.match(r.stdout, /^::error file=docs\/a\.json,title=lint heading-jump::/m);
  assert.match(r.stdout, /^::warning file=docs\/a\.json,title=lint long-sentence::/m);
  r = await call(dir, ['check', 'docs', '--gitlab']);
  assert.deepEqual(JSON.parse(r.stdout).map((i) => [i.check_name, i.severity]), [['lint/heading-jump', 'major'], ['lint/long-sentence', 'minor']]);
});

test('off leaves a rule out; without lint.severity the output is as before', async () => {
  let r = await call(repo(docOf(), { lint: { severity: { 'long-sentence': 'off' } } }), ['lint', 'docs/a.json', '--json']);
  // A rule the map leaves out stays a warning.
  assert.deepEqual(JSON.parse(r.stdout).map((p) => [p.rule, p.severity]), [['heading-jump', 'warning']]);
  r = await call(repo(docOf(), {}), ['lint', 'docs/a.json', '--json']);
  assert.deepEqual(JSON.parse(r.stdout).map((p) => Object.keys(p)), [['rule', 'path', 'message'], ['rule', 'path', 'message']]);
});

test('an unknown severity value or rule in lint.severity is a config error naming it', async () => {
  let r = await call(repo(docOf(), { lint: { severity: { 'heading-jump': 'fatal' } } }), ['check', 'docs']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /"lint\.severity\.heading-jump" must be "error", "warning", "off"/);
  r = await call(repo(docOf(), { lint: { severity: { 'heading-jmp': 'error' } } }), ['lint', 'docs/a.json']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown rule "heading-jmp" in lint\.severity/);
});

test('MCP lint and check give each row the severity their config sets', async () => {
  const lint = (await callTool({}, 'lint', { doc: docOf(), config: SEVERITY })).structuredContent.problems;
  assert.deepEqual(lint.map((p) => [p.rule, p.severity]), [['heading-jump', 'error'], ['long-sentence', 'warning']]);
  const check = (await callTool({}, 'check', { doc: docOf(), config: SEVERITY })).structuredContent.problems;
  assert.deepEqual(check.map((p) => [p.check, p.rule, p.severity]), [['lint', 'heading-jump', 'error'], ['lint', 'long-sentence', 'warning']]);
});
