// SPDX-License-Identifier: Apache-2.0
// check, lint and validate --format compact: one file:line:col: severity check/rule: message line per
// problem, at the line and column --sarif gives, sorted by file and line, each message on one line,
// and the examples/vscode problem matcher reads every line.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { compactLines } from './format-compact.js';
import { main } from './index.js';

const tasks = JSON.parse(fs.readFileSync(new URL('../../examples/vscode/.vscode/tasks.json', import.meta.url), 'utf8'));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'format-compact-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
process.chdir(tmp);

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const text = (value) => ({ type: 'text', value });
const heading = (level, words) => ({ type: 'heading', level, content: [text(words)] });
// Pretty JSON, so each block starts on a line of its own: a block with no type (invalid) and a heading jump (lint).
fs.mkdirSync('docs');
fs.writeFileSync('docs/a-invalid.json', JSON.stringify({ blocks: [heading(2, 'Tides'), { text: 'x' }] }, null, 2));
fs.writeFileSync('docs/b-lint.json', JSON.stringify({ blocks: [heading(2, 'Tides'), heading(4, 'Spring tides')] }, null, 2));
fs.mkdirSync('bad');
fs.writeFileSync('bad/c.json', '{\n  "blocks": [\n    }\n');

const LINE = /^(.+?):(\d+):(\d+): (error|warning) (\S+): (.*)$/;
const lines = (out) => out.split('\n').slice(0, -1);

test('check --format compact prints a validate error and a lint warning at the lines --sarif gives', async () => {
  const r = await call(['check', '--format', 'compact', 'docs']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, '');
  const got = lines(r.stdout);
  assert.equal(got.length, 2, r.stdout);
  assert.match(got[0], /^docs\/a-invalid\.json:\d+:\d+: error validate\/missing_required_field: \S/);
  assert.match(got[1], /^docs\/b-lint\.json:\d+:\d+: warning lint\/heading-jump: h2 is followed by h4/);
  const sarif = JSON.parse((await call(['check', '--sarif', 'docs'])).stdout).runs[0].results;
  const at = sarif.map((s) => `${s.locations[0].physicalLocation.artifactLocation.uri}:${s.locations[0].physicalLocation.region.startLine}:${s.locations[0].physicalLocation.region.startColumn}: ${s.level} ${s.ruleId}: ${s.message.text}`);
  assert.deepEqual(got, at.sort());
});

test('lint and validate --format compact print the same lines as check, each its own', async () => {
  const check = lines((await call(['check', '--format', 'compact', 'docs'])).stdout);
  const lint = await call(['lint', '--format', 'compact', 'docs']);
  assert.equal(lint.status, 1, lint.stderr);
  assert.deepEqual(lines(lint.stdout), check.filter((l) => l.includes(' lint/')));
  const validate = await call(['validate', '--format', 'compact', 'docs']);
  assert.equal(validate.status, 1, validate.stderr);
  assert.deepEqual(lines(validate.stdout), check.filter((l) => l.includes(' validate/')));
});

test('a file that does not parse is a read/json line at its bad spot, and the exit stays 2', async () => {
  for (const command of ['check', 'lint', 'validate']) {
    const r = await call([command, '--format', 'compact', 'bad']);
    assert.equal(r.status, 2, `${command}: ${r.stderr}`);
    assert.match(r.stdout, /^bad\/c\.json:3:5: error read\/json: /, command);
  }
});

test('a message holding a newline stays on one line; lines sort by file, then line; an unknown spot is 1:1', () => {
  const out = compactLines([
    { file: 'b.json', check: 'links', rule: 'missing', path: '/blocks/0', message: 'two\nlines' },
    { file: 'a.json', check: 'read', rule: 'json', path: '', message: 'late', line: 9, column: 2 },
    { file: 'a.json', check: 'read', rule: 'json', path: '', message: 'early', line: 2, column: 7 },
  ], new Map());
  assert.equal(out, 'a.json:2:7: error read/json: early\na.json:9:2: error read/json: late\nb.json:1:1: error links/missing: two\\u000alines\n');
});

test('the examples/vscode problem matcher reads both lines: file, line, column, severity, rule and message', async () => {
  const [task] = tasks.tasks;
  assert.match(task.command, /--format compact/);
  const p = task.problemMatcher.pattern;
  const re = new RegExp(p.regexp);
  const got = lines((await call(['check', '--format', 'compact', 'docs'])).stdout);
  for (const l of got) {
    const m = re.exec(l);
    assert.ok(m, l);
    assert.deepEqual([m[p.file], m[p.line], m[p.column], m[p.severity], m[p.code], m[p.message]], LINE.exec(l).slice(1), l);
  }
  assert.deepEqual(got.map((l) => re.exec(l)[p.severity]), ['error', 'warning']);
});

test('--format takes compact only, and not with --json', async () => {
  for (const args of [['check', '--format', 'text', 'docs'], ['check', '--format', 'compact', '--json', 'docs'], ['lint', '--format', 'compact', '--json', 'docs'], ['validate', '--format', 'compact', '--github', 'docs']]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '', args.join(' '));
  }
});
