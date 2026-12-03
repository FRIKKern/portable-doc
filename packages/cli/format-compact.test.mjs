// SPDX-License-Identifier: Apache-2.0
// check, lint and validate --format compact print one file:line:col: severity check/rule: message line per
// problem, at the line and column --sarif gives, sorted by file then line, each message on one line; the
// examples/vscode task's problem matcher reads those lines.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { compactLines } from './check-compact.js';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'format-compact-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
process.chdir(tmp);

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// Pretty JSON, so each block starts on its own line: a block with no type, and a heading that jumps from h2 to h4.
fs.mkdirSync('docs');
fs.writeFileSync('docs/a-invalid.json', JSON.stringify({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Tides.' }] }, { text: 'A block with no type' }] }, null, 2));
const heading = (level, value) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
fs.writeFileSync('docs/b-jump.json', JSON.stringify({ blocks: [heading(2, 'Tides'), heading(4, 'Spring tides')] }, null, 2));

const tasks = JSON.parse(fs.readFileSync(new URL('../../examples/vscode/.vscode/tasks.json', import.meta.url), 'utf8'));
const matcher = tasks.tasks.find((t) => t.label === 'portable-doc check').problemMatcher;
const MATCH = new RegExp(matcher.pattern.regexp);
const LINE = /^(.+):(\d+):(\d+): (error|warning) ([\w-]+)\/([\w-]+): (.+)$/;
const lines = (stdout) => stdout.split('\n').filter(Boolean);

/** Each result of check --sarif over `docs`, as { file, line, column } by its rule id. */
async function sarifSpots() {
  const r = await call(['check', '--sarif', 'docs']);
  const results = JSON.parse(r.stdout).runs[0].results;
  return new Map(results.map((x) => {
    const { artifactLocation, region } = x.locations[0].physicalLocation;
    return [x.ruleId, { file: artifactLocation.uri, line: region.startLine, column: region.startColumn }];
  }));
}

test('check --format compact prints a validate error and a lint warning, one line each, at the lines --sarif gives', async () => {
  const r = await call(['check', '--format', 'compact', 'docs']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, '');
  const got = lines(r.stdout);
  assert.equal(got.length, 2, r.stdout);
  const spots = await sarifSpots();
  const [invalid, jump] = got.map((l) => l.match(LINE));
  assert.ok(invalid && jump, r.stdout);
  assert.deepEqual([invalid[4], invalid[5], invalid[6]], ['error', 'validate', 'missing_required_field']);
  assert.deepEqual([jump[4], jump[5], jump[6]], ['warning', 'lint', 'heading-jump']);
  for (const [m, id] of [[invalid, 'validate/missing_required_field'], [jump, 'lint/heading-jump']]) {
    const spot = spots.get(id);
    assert.ok(spot, `--sarif has ${id}`);
    assert.equal(path.resolve(m[1]), path.resolve(spot.file));
    assert.deepEqual([Number(m[2]), Number(m[3])], [spot.line, spot.column], id);
  }
  // The heading that jumps is the second block of pretty JSON: past line 1, not the 1:1 of an unknown place.
  assert.ok(Number(jump[2]) > 1, got[1]);
});

test('lint and validate --format compact print the same lines as check for their own problems', async () => {
  const all = lines((await call(['check', '--format', 'compact', 'docs'])).stdout);
  const lint = await call(['lint', '--format', 'compact', 'docs']);
  assert.equal(lint.status, 1, lint.stderr);
  assert.deepEqual(lines(lint.stdout), all.filter((l) => l.includes(' lint/')));
  const validate = await call(['validate', '--format', 'compact', 'docs']);
  assert.equal(validate.status, 1, validate.stderr);
  assert.deepEqual(lines(validate.stdout), all.filter((l) => l.includes(' validate/')));
});

test('a file that does not parse is a read/json line at its own line and column; exit 2 stays', async () => {
  fs.mkdirSync('broken');
  fs.writeFileSync('broken/c.json', '{\n  "blocks": [\n    {"type": "paragraph",,}\n  ]\n}\n');
  const r = await call(['validate', '--format', 'compact', 'broken']);
  assert.equal(r.status, 2, r.stderr);
  const [one, ...rest] = lines(r.stdout);
  assert.deepEqual(rest, []);
  assert.match(one, /^(\.\/)?broken\/c\.json:3:\d+: error read\/json: /);
});

test('the lines are sorted by file, then line, and a message holding a newline stays on one line', () => {
  const problems = [
    { file: 'b.json', check: 'read', rule: 'json', path: '', message: 'bad', line: 3, column: 2 },
    { file: 'a.json', check: 'lint', rule: 'terms', path: '/blocks/0', message: 'two\nlines\r', line: 9, column: 1 },
    { file: 'a.json', check: 'validate', rule: 'unknown_block_type', path: '/blocks/1', message: 'x' },
  ];
  assert.equal(compactLines(problems, new Map()), [
    'a.json:1:1: error validate/unknown_block_type: x',
    'a.json:9:1: warning lint/terms: two\\u000alines\\u000d',
    'b.json:3:2: error read/json: bad',
    '',
  ].join('\n'));
});

test('the examples/vscode problem matcher reads both lines: file, line, column, severity, code and message', async () => {
  const got = lines((await call(['check', '--format', 'compact', 'docs'])).stdout);
  for (const l of got) {
    const m = l.match(MATCH);
    assert.ok(m, `the matcher does not match: ${l}`);
    const n = l.match(LINE);
    const p = matcher.pattern;
    assert.deepEqual([m[p.file], m[p.line], m[p.column], m[p.severity], m[p.code], m[p.message]], [n[1], n[2], n[3], n[4], `${n[5]}/${n[6]}`, n[7]]);
  }
});

test('--format takes compact only, and compact cannot go with --json', async () => {
  for (const command of ['check', 'lint', 'validate']) {
    const other = await call([command, '--format', 'tsv', 'docs']);
    assert.equal(other.status, 2, command);
    assert.match(other.stderr, /--format takes compact/);
    const both = await call([command, '--format', 'compact', '--json', 'docs']);
    assert.equal(both.status, 2, command);
  }
});
