// SPDX-License-Identifier: Apache-2.0
// check, lint and validate --format compact: one file:line:col: severity check/rule: message line per
// problem, at the line and column --sarif gives, which examples/vscode's problem matcher reads.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { compactLines } from './compact.js';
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

// Pretty JSON, so each block starts on its own line: a block with no type (invalid) and a heading jump (lint).
fs.mkdirSync('docs');
fs.writeFileSync('docs/a-invalid.json', JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Tides.' }, { text: 'The harbour at dawn.' }] }, null, 2));
fs.writeFileSync('docs/b-jump.json', JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Tides' }, { type: 'heading', level: 4, text: 'Spring tides' }] }, null, 2));
const matcher = JSON.parse(fs.readFileSync(new URL('../../examples/vscode/.vscode/tasks.json', import.meta.url), 'utf8')).tasks[0].problemMatcher.pattern;

/** --sarif's line and column for each rule, the places compact must give. */
async function sarifSpots() {
  const log = JSON.parse((await call(['check', '--sarif', 'docs'])).stdout);
  return new Map(log.runs[0].results.map((x) => [x.ruleId, x.locations[0].physicalLocation.region]));
}

test('check --format compact prints one line per problem at --sarif\'s line and column, sorted by file', async () => {
  const r = await call(['check', 'docs', '--format', 'compact']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, '');
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 2, r.stdout);
  const spots = await sarifSpots();
  const missing = spots.get('validate/missing_required_field');
  const jump = spots.get('lint/heading-jump');
  assert.ok(missing && jump, JSON.stringify([...spots]));
  assert.match(lines[0], new RegExp(`^docs/a-invalid\\.json:${missing.startLine}:${missing.startColumn}: error validate/missing_required_field: \\S`));
  assert.match(lines[1], new RegExp(`^docs/b-jump\\.json:${jump.startLine}:${jump.startColumn}: warning lint/heading-jump: \\S`));
  assert.ok(missing.startLine > 3 && jump.startLine > 3, 'each is the second block, not the root');
});

test('validate and lint --format compact print the same lines as check for their own problems', async () => {
  const check = (await call(['check', 'docs', '--format', 'compact'])).stdout.split('\n');
  const v = await call(['validate', 'docs', '--format', 'compact']);
  assert.equal(v.status, 1, v.stderr);
  assert.equal(v.stdout, `${check[0]}\n`);
  const l = await call(['lint', 'docs', '--format', 'compact']);
  assert.equal(l.status, 1, l.stderr);
  assert.equal(l.stdout, `${check[1]}\n`);
});

test('a file that does not parse at a known place is a line at 1:1; other forms and values are usage errors', async () => {
  fs.mkdirSync('empty');
  fs.writeFileSync('empty/blank.json', '');
  const r = await call(['check', 'empty', '--format', 'compact']);
  assert.equal(r.status, 2);
  assert.match(r.stdout, /^empty\/blank\.json:1:1: error read\/json: .+\n$/);
  for (const args of [['check', 'docs', '--format', 'compact', '--json'], ['lint', 'docs', '--format', 'compact', '--json'], ['validate', 'docs', '--format', 'compact', '--github'], ['check', 'docs', '--format', 'tight']]) {
    assert.equal((await call(args)).status, 2, args.join(' '));
  }
});

test('a message holding a newline or a bidi override stays on one line', () => {
  const out = compactLines([{ file: 'a.json', check: 'links', rule: 'missing', path: '/blocks/0', message: 'two\nlines‮ here' }]);
  assert.equal(out, 'a.json:1:1: error links/missing: two\\u000alines\\u202e here\n');
});

test('the examples/vscode problem matcher reads every compact line', async () => {
  const re = new RegExp(matcher.regexp);
  const lines = (await call(['check', 'docs', '--format', 'compact'])).stdout.trimEnd().split('\n');
  for (const line of lines) {
    const m = re.exec(line);
    assert.ok(m, line);
    const [file, at, col, severity, code] = [m[matcher.file], m[matcher.line], m[matcher.column], m[matcher.severity], m[matcher.code]];
    assert.match(file, /^docs\/[ab]-[a-z]+\.json$/);
    assert.ok(Number(at) > 0 && Number(col) > 0, line);
    assert.ok(['error', 'warning'].includes(severity), line);
    assert.ok(['validate/missing_required_field', 'lint/heading-jump'].includes(code), line);
    assert.equal(m[matcher.message], line.slice(line.indexOf(`${code}: `) + code.length + 2));
  }
});
