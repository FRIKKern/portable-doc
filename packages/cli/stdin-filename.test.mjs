// SPDX-License-Identifier: Apache-2.0
// --stdin-filename: check, lint, validate and format read the doc an editor or hook pipes to stdin, but
// take portable-doc.json, relative links and the name they print from the path given, which is never read nor written.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import { MAX_STDIN_BYTES } from './shared.js';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stdin-filename-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// A repo whose docs/ folder has its own lint choices; docs/a.json on disk is not even JSON, so a read of it shows.
fs.mkdirSync(path.join(tmp, '.git'));
fs.mkdirSync(path.join(tmp, 'docs'));
fs.writeFileSync(path.join(tmp, 'docs', 'portable-doc.json'), JSON.stringify({ lint: { ignore: ['empty-paragraph'] } }));
const words = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }] });
fs.writeFileSync(path.join(tmp, 'docs', 'other.json'), JSON.stringify({ blocks: [words('Other')] }));
const onDisk = '{not json';
fs.writeFileSync(path.join(tmp, 'docs', 'a.json'), onDisk);
const doc = { blocks: [words('The tide table', './other.json'), { type: 'paragraph', content: [] }, words('The fuel prices', './gone.json')] };
const piped = `${JSON.stringify(doc, null, 2)}\n`;

const run = (args, input = piped) => spawnSync(process.execPath, [bin, ...args], { cwd: tmp, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const unchanged = () => assert.equal(fs.readFileSync(path.join(tmp, 'docs', 'a.json'), 'utf8'), onDisk);

test('lint --stdin-filename docs/a.json uses docs/portable-doc.json and names docs/a.json', () => {
  const plain = run(['lint', '--only', 'empty-paragraph']);
  assert.equal(plain.status, 1, plain.stderr);
  assert.match(plain.stdout, /^<stdin>: empty-paragraph at \/blocks\/1/);
  const named = run(['lint', '--stdin-filename', 'docs/a.json']);
  assert.equal(named.status, 0, named.stdout + named.stderr);
  assert.equal(named.stdout, '');
  const flagged = run(['lint', '--stdin-filename', 'docs/a.json', '--only', 'empty-paragraph']);
  assert.match(flagged.stdout, /^docs\/a\.json: empty-paragraph at \/blocks\/1/);
  unchanged();
});

test('check --stdin-filename docs/a.json resolves ./other.json from docs/, takes its config and names docs/a.json', () => {
  const r = run(['check', '--json', '--stdin-filename', 'docs/a.json']);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [{ file: 'docs/a.json', check: 'links', rule: 'missing', path: '/blocks/2', message: './gone.json is not there' }]);
  // The blocks are placed in the text as piped: line 1:1 would mean it fell back on the file, which is not JSON.
  const compact = run(['check', '--format', 'compact', '--stdin-filename', 'docs/a.json']);
  const line = piped.split('\n').findIndex((l) => l.includes('./gone.json'));
  assert.match(compact.stdout, /^docs\/a\.json:(\d+):\d+: error links\/missing: \.\/gone\.json is not there\n$/);
  assert.ok(Number(compact.stdout.split(':')[1]) > 1 && Number(compact.stdout.split(':')[1]) <= line + 1, compact.stdout);
  const refused = run(['check', '-']);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /--stdin-filename/);
  unchanged();
});

test('validate --stdin-filename names the doc by the path', () => {
  const r = run(['validate', '--stdin-filename', 'docs/a.json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'docs/a.json: ok\n');
  unchanged();
});

test('format --stdin-filename prints the doc laid out and never writes the file; --write with stdin is a usage error', () => {
  const printed = run(['format', '--stdin-filename', 'docs/a.json'], JSON.stringify(doc));
  assert.equal(printed.status, 0, printed.stderr);
  assert.equal(printed.stdout, piped);
  const checked = run(['format', '--check', '--stdin-filename', 'docs/a.json'], JSON.stringify(doc));
  assert.equal(checked.status, 1, checked.stderr);
  assert.match(checked.stdout, /^docs\/a\.json: not formatted\n/);
  for (const args of [['format', '--write', '--stdin-filename', 'docs/a.json'], ['check', '--fix', '--stdin-filename', 'docs/a.json'], ['lint', '--stdin-filename', 'docs/a.json', 'docs/other.json']]) {
    const r = run(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--stdin-filename/, args.join(' '));
  }
  unchanged();
});

test('stdin is refused past validate limit', () => {
  const r = run(['validate', '--stdin-filename', 'docs/a.json'], `${' '.repeat(MAX_STDIN_BYTES)}[]`);
  assert.equal(r.status, 2, r.stdout);
  assert.equal(r.stderr, 'docs/a.json: is over 16 MiB, the most validate takes; not read\n');
});
