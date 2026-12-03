// SPDX-License-Identifier: Apache-2.0
// portable-doc.json lint.severity sets each lint rule to error, warning or off; lint and check say each
// problem's severity in every output, and check --fail-on error fails only on errors.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-severity-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
process.chdir(tmp);

async function callWith(args, env) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, env };
  r.status = await main(args, io);
  return r;
}
const call = (args) => callWith(args, {});

// 41 words, no word twice in a row: over long-sentence's 35.
const LONG = 'The boats leave the harbour at dawn when the tide turns and the wind drops, so every crew checks ropes, fuel, charts and radios before anyone casts off from that long stone pier near our small town on a cold grey morning.';
const doc = (level) => ({
  title: 'Harbour',
  blocks: [
    { type: 'heading', level: 2, text: 'Tides' },
    { type: 'heading', level, text: 'Fuel' },
    { type: 'paragraph', text: LONG },
  ],
});
const write = (name, value) => fs.writeFileSync(name, `${JSON.stringify(value, null, 2)}\n`);
const config = (severity) => write('portable-doc.json', { lint: { severity } });

fs.mkdirSync('docs');
fs.mkdirSync('fixed');
write('docs/harbour.json', doc(4));
write('fixed/harbour.json', doc(3));
config({ 'long-sentence': 'warning', 'heading-jump': 'error' });

test('lint says error for the jump and warning for the long sentence, in text and --json', async () => {
  const r = await call(['lint', 'docs/harbour.json']);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trim().split('\n');
  assert.equal(lines.length, 2, r.stdout);
  assert.match(lines.find((l) => l.includes('heading-jump')), /^docs\/harbour\.json: error heading-jump at \/blocks\/1: /);
  assert.match(lines.find((l) => l.includes('long-sentence')), /^docs\/harbour\.json: warning long-sentence at \/blocks\/2: /);
  const rows = JSON.parse((await call(['lint', 'docs/harbour.json', '--json'])).stdout);
  assert.deepEqual(rows.map((p) => [p.rule, p.severity]).sort(), [['heading-jump', 'error'], ['long-sentence', 'warning']]);
  const compact = (await call(['lint', 'docs/harbour.json', '--format', 'compact'])).stdout;
  assert.match(compact, /: error lint\/heading-jump: /);
  assert.match(compact, /: warning lint\/long-sentence: /);
});

test('check prints one error and one warning, and --fail-on error exits 1 only for the jump', async () => {
  const r = await call(['check', 'docs', '--fail-on', 'error']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const lines = r.stdout.split('\n').filter((l) => l.startsWith('docs/'));
  assert.equal(lines.filter((l) => l.startsWith('docs/harbour.json: error lint heading-jump at /blocks/1: ')).length, 1, r.stdout);
  assert.equal(lines.filter((l) => l.startsWith('docs/harbour.json: warning lint long-sentence at /blocks/2: ')).length, 1, r.stdout);
  assert.equal(lines.length, 2, r.stdout);
  const rows = JSON.parse((await call(['check', 'docs', '--json'])).stdout);
  assert.deepEqual(rows.map((p) => [p.check, p.rule, p.severity]).sort(), [['lint', 'heading-jump', 'error'], ['lint', 'long-sentence', 'warning']]);
  const github = (await call(['check', 'docs', '--github'])).stdout;
  assert.match(github, /^::error file=docs\/harbour\.json,title=lint heading-jump::/m);
  assert.match(github, /^::warning file=docs\/harbour\.json,title=lint long-sentence::/m);
});

test('with the jump fixed, --fail-on error exits 0 despite the warning; the default still fails on it', async () => {
  const r = await call(['check', 'fixed', '--fail-on', 'error']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^fixed\/harbour\.json: warning lint long-sentence at \/blocks\/2: /m);
  assert.doesNotMatch(r.stdout, /heading-jump/);
  assert.equal((await call(['check', 'fixed'])).status, 1);
  assert.equal((await call(['check', 'fixed', '--fail-on', 'warning'])).status, 1);
  // The job summary agrees with the exit code.
  const summary = path.join(tmp, 'summary.md');
  const github = await callWith(['check', 'fixed', '--github', '--fail-on', 'error'], { GITHUB_STEP_SUMMARY: summary });
  assert.equal(github.status, 0, github.stderr);
  assert.match(fs.readFileSync(summary, 'utf8'), /^## portable-doc check: passed/);
});

test('--sarif and --gitlab levels follow the severities', async () => {
  const sarif = JSON.parse((await call(['check', 'docs', '--sarif'])).stdout);
  const levels = Object.fromEntries(sarif.runs[0].results.map((x) => [x.ruleId, x.level]));
  assert.deepEqual(levels, { 'lint/heading-jump': 'error', 'lint/long-sentence': 'warning' });
  const gitlab = JSON.parse((await call(['check', 'docs', '--gitlab'])).stdout);
  assert.deepEqual(Object.fromEntries(gitlab.map((x) => [x.check_name, x.severity])), { 'lint/heading-jump': 'major', 'lint/long-sentence': 'minor' });
});

test('a rule set to off is left out, as --ignore leaves it', async () => {
  config({ 'long-sentence': 'off', 'heading-jump': 'error' });
  try {
    const rows = JSON.parse((await call(['check', 'docs', '--json'])).stdout);
    assert.deepEqual(rows.map((p) => p.rule), ['heading-jump']);
    assert.equal((await call(['lint', 'fixed/harbour.json'])).status, 0);
  } finally {
    config({ 'long-sentence': 'warning', 'heading-jump': 'error' });
  }
});

test('an unknown severity value or rule in lint.severity is a config error, and so is a bad --fail-on', async () => {
  try {
    config({ 'heading-jump': 'fatal' });
    const r = await call(['check', 'docs']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /"lint\.severity\.heading-jump" must be "error", "warning" or "off"/);
    assert.equal((await call(['lint', 'docs/harbour.json'])).status, 2);
    config({ 'heading-jmp': 'error' });
    const near = await call(['check', 'docs']);
    assert.equal(near.status, 2);
    assert.match(near.stderr, /unknown rule "heading-jmp" in lint\.severity/);
  } finally {
    config({ 'long-sentence': 'warning', 'heading-jump': 'error' });
  }
  const r = await call(['check', 'docs', '--fail-on', 'notice']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--fail-on takes error or warning, not notice/);
});

test('without lint.severity the rows are as before and --fail-on error fails on validate problems only', async () => {
  const rows = JSON.parse((await call(['check', 'docs', '--json', '--no-config'])).stdout);
  assert.ok(rows.length && rows.every((p) => !Object.hasOwn(p, 'severity')), JSON.stringify(rows));
  assert.equal((await call(['check', 'docs', '--no-config', '--fail-on', 'error'])).status, 0);
  write('broken.json', { blocks: [{ type: 'nope' }] });
  assert.equal((await call(['check', 'broken.json', '--no-config', '--fail-on', 'error'])).status, 1);
});
