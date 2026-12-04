// SPDX-License-Identifier: Apache-2.0
// check --format markdown: a pull request comment to post as is. Totals heading, a table per doc
// (docs with the most errors first, rows by severity), messages escaped for table cells, new problems
// before those a baseline holds, long lists collapsed and the whole kept under GitHub's comment limit.
// Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { COMMENT_LIMIT, commentMarkdown } from './check-comment.js';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-markdown-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
process.chdir(tmp);
fs.mkdirSync('.git');

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const para = (id, text) => ({ id, type: 'paragraph', text });
const put = (file, blocks) => fs.writeFileSync(file, JSON.stringify({ title: 'Harbour', blocks }, null, 2));
// Three docs with problems: one with an error and a warning, one with two warnings, one with one warning.
fs.mkdirSync('docs');
put('docs/a-tides.json', [para('one', 'Moor the the boat.'), { id: 'two', text: 'No type here.' }]);
put('docs/b-ropes.json', [para('one', 'Coil the the rope.'), para('two', 'Check the the knot.')]);
put('docs/c-boats.json', [para('one', 'Paint the the hull.')]);
put('docs/d-clean.json', [para('one', 'All is well.')]);

test('a folder with problems in three docs gives the totals heading and a table per doc, most errors first, rows by severity', async () => {
  const r = await call(['check', 'docs', '--format', 'markdown', '--no-config', '--skip', 'links']);
  assert.equal(r.status, 1, r.stderr);
  const out = r.stdout;
  assert.match(out, /^## portable-doc check: 1 error, 4 warnings in 3 docs\n/);
  const heads = [...out.matchAll(/^#### (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(heads, ['docs/a-tides.json: 1 error, 1 warning', 'docs/b-ropes.json: 0 errors, 2 warnings', 'docs/c-boats.json: 0 errors, 1 warning']);
  assert.equal(out.match(/^\| Line \| Severity \| Check \| Message \|$/gm).length, 3);
  const tides = out.slice(out.indexOf('#### docs/a-tides'), out.indexOf('#### docs/b-ropes'));
  const rows = tides.split('\n').filter((l) => /^\| \d/.test(l));
  assert.equal(rows.length, 2);
  assert.match(rows[0], /^\| \d+ \| error \| validate\/\S+ \|/);
  assert.match(rows[1], /^\| \d+ \| warning \| lint\/repeated-word \|/);
  assert.doesNotMatch(out, /d-clean/);
  assert.doesNotMatch(out, /<details>/);
});

test('messages are escaped for a table cell: pipes, backticks and newlines', () => {
  const out = commentMarkdown([{ file: 'a.json', check: 'lint', rule: 'bare-url', path: '/blocks/0', message: 'one | two `code`\nthree' }], null, new Map());
  const row = out.split('\n').find((l) => l.includes('bare-url'));
  assert.equal(row, '|   | warning | lint/bare-url | one \\| two \\`code\\` three |');
});

test('with a baseline the new problems come first and the old ones are in a collapsed <details>', async () => {
  fs.mkdirSync('held');
  put('held/a.json', [para('one', 'Moor the the boat.')]);
  assert.equal((await call(['check', 'held', '--write-baseline', 'base.json', '--no-config'])).status, 0);
  put('held/a.json', [para('one', 'Moor the the boat.'), para('two', 'Check the the tide.')]);
  const r = await call(['check', 'held', '--baseline', 'base.json', '--no-config', '--format', 'markdown']);
  assert.equal(r.status, 1, r.stderr);
  const out = r.stdout;
  assert.match(out, /^## portable-doc check: 0 errors, 1 warning in 1 doc; 1 problem already there\n/);
  const fresh = out.indexOf('### New: 1 problem');
  const old = out.indexOf('<details><summary>Already there: 1 problem</summary>');
  assert.ok(fresh > 0 && old > fresh, out);
  assert.match(out.slice(fresh, old), /Check the the tide|repeated-word/);
  assert.match(out.slice(old), /repeated-word[\s\S]*<\/details>\n$/);
  assert.match(r.stderr, /^baseline: 1 hidden$/m);
});

test('2,000 problems stay under 65,536 characters, collapsed past 50 a doc, with a left-out line', () => {
  const problems = [];
  for (let d = 0; d < 10; d++) {
    for (let i = 0; i < 200; i++) problems.push({ file: `docs/doc-${d}.json`, check: 'lint', rule: 'repeated-word', path: `/blocks/${i}`, message: `${'the word repeats '.repeat(4)}at block ${i}` });
  }
  const out = commentMarkdown(problems, null, new Map());
  assert.ok(out.length < COMMENT_LIMIT, `${out.length} characters`);
  assert.match(out, /^## portable-doc check: 0 errors, 2000 warnings in 10 docs\n/);
  assert.match(out, /<details><summary>150 more problems in this doc<\/summary>/);
  const listed = out.split('\n').filter((l) => l.startsWith('|   | warning')).length;
  const left = Number(out.match(/\n(\d+) problems left out to keep this comment under GitHub's 65,536 characters; run portable-doc check to see them all\.\n$/)?.[1]);
  assert.equal(listed + left, 2000, out.slice(-300));
  assert.equal(out.split('<details>').length, out.split('</details>').length, 'every <details> is closed');
});

test('--blob-url adds file#Lline links and --docs-url rule links; a non-http --blob-url exits 2', async () => {
  const r = await call(['check', 'docs/c-boats.json', '--format', 'markdown', '--no-config', '--blob-url', 'https://forge.example/o/r/blob/abc', '--docs-url', 'https://docs.example/pd']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^#### \[docs\/c-boats\.json\]\(https:\/\/forge\.example\/o\/r\/blob\/abc\/docs\/c-boats\.json\): 0 errors, 1 warning$/m);
  assert.match(r.stdout, /^\| \[(\d+)\]\(https:\/\/forge\.example\/o\/r\/blob\/abc\/docs\/c-boats\.json#L\1\) \| warning \| \[lint\/repeated-word\]\(https:\/\/docs\.example\/pd\/lint-rules\.html#repeated-word\) \|/m);
  for (const args of [['--blob-url', 'javascript:alert(1)'], ['--blob-url', 'file:///etc'], ['--docs-url', 'not a url']]) {
    const bad = await call(['check', 'docs', '--format', 'markdown', ...args]);
    assert.equal(bad.status, 2, args.join(' '));
    assert.match(bad.stderr, /takes an http or https address/);
  }
  assert.equal((await call(['check', 'docs', '--blob-url', 'https://forge.example/'])).status, 2, '--blob-url without --format markdown');
});

test('-o writes the comment to a file and nothing to stdout', async () => {
  const r = await call(['check', 'docs/c-boats.json', '--format', 'markdown', '--no-config', '-o', 'comment.md']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, '');
  assert.match(fs.readFileSync('comment.md', 'utf8'), /^## portable-doc check: 0 errors, 1 warning in 1 doc\n/);
});
