// SPDX-License-Identifier: Apache-2.0
// --stdin-filename: check, lint, validate and format read the doc from stdin, while portable-doc.json,
// relative links and every printed name come from the path given; the file there is never read or written.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { MAX_STDIN_BYTES } from './shared.js';

const text = (value) => [{ type: 'text', value }];
const link = (value, href) => [{ type: 'text', value, marks: [{ type: 'link', href }] }];
const DOC = {
  blocks: [
    { type: 'heading', level: 1, content: text('Guide') },
    { type: 'heading', level: 3, content: text('Setup') },
    { type: 'paragraph', content: [] },
    { type: 'paragraph', content: link('The setup steps', './other.json') },
    { type: 'paragraph', content: link('The old steps', './gone.json') },
  ],
};
const LAID = `${JSON.stringify(DOC, null, 2)}\n`;
const ON_DISK = 'not json: the file on disk must not be read';

// A git root whose own portable-doc.json leaves heading-jump out, and docs/ whose portable-doc.json
// leaves empty-paragraph out; docs/other.json is there, ./other.json at the root is not.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-stdin-filename-'));
fs.mkdirSync(path.join(dir, '.git'));
fs.mkdirSync(path.join(dir, 'docs'));
fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { ignore: ['heading-jump'] } }));
fs.writeFileSync(path.join(dir, 'docs', 'portable-doc.json'), JSON.stringify({ lint: { ignore: ['empty-paragraph'] } }));
fs.writeFileSync(path.join(dir, 'docs', 'other.json'), JSON.stringify({ blocks: [] }));
const disk = path.join(dir, 'docs', 'a.json');
fs.writeFileSync(disk, ON_DISK);

async function call(args, input = LAID) {
  const r = { stdout: '', stderr: '', reads: [] };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async (max) => (r.reads.push(max), input), stdinIsTTY: false, stdoutIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  assert.equal(fs.readFileSync(disk, 'utf8'), ON_DISK, 'the file --stdin-filename names was written');
  return r;
}

test('lint uses the portable-doc.json found from the named file and names it on every line', async () => {
  const r = await call(['lint', '--stdin-filename', 'docs/a.json']);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trim().split('\n');
  assert.ok(lines.every((l) => l.startsWith('docs/a.json: ')), r.stdout);
  assert.ok(lines.some((l) => l.includes(' heading-jump at /blocks/1')), r.stdout);
  assert.ok(!lines.some((l) => l.includes(' empty-paragraph ')), r.stdout);
  // Plain stdin keeps the working folder's config and the <stdin> name.
  const plain = await call(['lint', '-']);
  assert.ok(plain.stdout.includes('<stdin>: empty-paragraph at /blocks/2'), plain.stdout);
  assert.ok(!plain.stdout.includes('heading-jump'), plain.stdout);
});

test('check resolves relative links from the named file and names it', async () => {
  const r = await call(['check', '--stdin-filename', 'docs/a.json', '--skip', 'lint']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^docs\/a\.json: links missing at \/blocks\/4: \.\/gone\.json is not there$/m);
  assert.doesNotMatch(r.stdout, /other\.json/);
  assert.match(r.stdout, /^validate: 0 problems$/m);
  assert.match(r.stdout, /^links: 1 problem$/m);
  assert.deepEqual(r.reads, [MAX_STDIN_BYTES]);
  // --format compact names the path too and places stdin's problems at 1:1, never in the file on disk.
  const compact = await call(['check', '--stdin-filename', 'docs/a.json', '--skip', 'lint', '--format', 'compact']);
  assert.equal(compact.status, 1, compact.stderr);
  assert.equal(compact.stdout, 'docs/a.json:1:1: error links/missing: ./gone.json is not there\n');
});

test('validate names the doc by the path and reads stdin, not the file there', async () => {
  const r = await call(['validate', '--stdin-filename', 'docs/a.json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'docs/a.json: ok\n');
  const json = await call(['validate', '--stdin-filename', 'docs/a.json', '--json']);
  assert.equal(JSON.parse(json.stdout).files[0].file, 'docs/a.json');
});

test('format prints to stdout and checks by the named file; --write with stdin is a usage error', async () => {
  const printed = await call(['format', '--stdin-filename', 'docs/a.json'], JSON.stringify(DOC));
  assert.equal(printed.status, 0, printed.stderr);
  assert.equal(printed.stdout, LAID);
  const checked = await call(['format', '--check', '--stdin-filename', 'docs/a.json'], JSON.stringify(DOC));
  assert.equal(checked.status, 1, checked.stderr);
  assert.match(checked.stdout, /^docs\/a\.json: not formatted$/m);
  assert.equal((await call(['format', '--check', '--stdin-filename', 'docs/a.json'])).status, 0);
  const write = await call(['format', '--write', '--stdin-filename', 'docs/a.json']);
  assert.equal(write.status, 2);
  assert.match(write.stderr, /--write rewrites files, so it needs files, not stdin/);
});

test('a file beside the flag, a flag that needs files, or stdin past the limit is refused', async () => {
  const both = await call(['lint', 'docs/other.json', '--stdin-filename', 'docs/a.json']);
  assert.equal(both.status, 2);
  assert.match(both.stderr, /--stdin-filename names the doc on stdin, so give no file/);
  for (const flag of ['--fix', '--cache', '--sarif']) {
    const r = await call(['check', '--stdin-filename', 'docs/a.json', flag]);
    assert.equal(r.status, 2, flag);
    assert.match(r.stderr, new RegExp(`--stdin-filename cannot go with ${flag}`));
  }
  const big = await call(['validate', '--stdin-filename', 'docs/a.json'], 'x'.repeat(MAX_STDIN_BYTES + 1));
  assert.equal(big.status, 2);
  assert.equal(big.stderr, 'docs/a.json: is over 32 MiB, the most read from stdin\n');
});
