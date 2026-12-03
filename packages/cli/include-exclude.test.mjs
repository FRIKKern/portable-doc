// SPDX-License-Identifier: Apache-2.0
// --include and --exclude narrow one run's folder walks, after portable-doc.json's exclude.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { takePicks } from './pick.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// Each doc has one lint problem ("the the"), so check --json names every doc it read.
const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Tie the the boat to the pier.' }] }] };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'include-exclude-'));
for (const name of ['guides/a.json', 'guides/b.json', 'api/c.json', 'guides/old/e.json']) {
  fs.mkdirSync(path.dirname(path.join(dir, 'docs', name)), { recursive: true });
  fs.writeFileSync(path.join(dir, 'docs', name), JSON.stringify(doc));
}
fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ exclude: ['docs/guides/old'] }));
const home = process.cwd();
process.chdir(dir);
after(() => {
  process.chdir(home);
  fs.rmSync(dir, { recursive: true, force: true });
});

const A = 'docs/guides/a.json'.split('/').join(path.sep);
const B = 'docs/guides/b.json'.split('/').join(path.sep);
const C = 'docs/api/c.json'.split('/').join(path.sep);
const checked = async (...flags) => {
  const r = await call(['check', 'docs', '--json'].concat(flags));
  assert.equal(r.status, 1, r.stderr);
  return { files: Array.from(new Set(JSON.parse(r.stdout).map((p) => p.file))).sort(), stderr: r.stderr };
};

test('check --include keeps only the matching docs, and portable-doc.json\'s skipped folder stays skipped', async () => {
  assert.deepEqual((await checked()).files, [C, A, B]);
  const only = await checked('--include', 'guides/**');
  assert.deepEqual(only.files, [A, B]);
  assert.equal(only.stderr, '');
  assert.deepEqual((await checked('--include=guides/**', '--include', 'api')).files, [C, A, B]);
});

test('check --exclude leaves the matching docs out, after --include', async () => {
  assert.deepEqual((await checked('--exclude', '**/b.json')).files, [C, A]);
  assert.deepEqual((await checked('--include', 'guides/**', '--exclude', '**/b.json')).files, [A]);
  assert.deepEqual((await checked('--include', 'Guides/**', '--include', 'guides/a.json')).files, [A], 'case counts');
});

test('a glob that matches no file warns; one that leaves the folder empty is a usage error', async () => {
  const r = await checked('--exclude', 'nothing/**');
  assert.deepEqual(r.files, [C, A, B]);
  assert.equal(r.stderr, 'portable-doc check: warning: --exclude "nothing/**" matches no file\n');
  const none = await call(['check', 'docs', '--include', 'nothing/**']);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /no \.json file in docs is left by --include and --exclude/);
  const bare = await call(['check', 'docs', '--include']);
  assert.equal(bare.status, 2);
  assert.match(bare.stderr, /--include needs a glob/);
});

test('stats and report honour the same flags', async () => {
  const stats = await call(['stats', 'docs', '--json', '--include', 'guides/**', '--exclude', '**/b.json']);
  assert.equal(stats.status, 0, stats.stderr);
  assert.deepEqual(JSON.parse(stats.stdout).docs.map((d) => d.file), [A]);
  const report = await call(['report', 'docs', '--json', '--exclude', 'guides']);
  assert.equal(report.status, 0, report.stderr);
  assert.deepEqual(JSON.parse(report.stdout).docs.map((d) => d.file), [C]);
});

test('every folder-walking command narrows its walk', async () => {
  for (const args of [['lint', 'docs'], ['links', 'docs'], ['words', 'docs'], ['tasks', 'docs'], ['graph', 'docs'], ['search', 'boat', 'docs']]) {
    const r = await call(args.concat(['--include', 'nothing/**']));
    assert.equal(r.status, 2, `${args[0]}: ${r.stderr}`);
    assert.match(r.stderr, /is left by --include and --exclude/, args[0]);
  }
});

test('takePicks takes both flags off before --, in either form, and leaves the rest in order', () => {
  assert.deepEqual(takePicks(['a', '--include=g/**', '--json', '--exclude', 'x', '--', '--include']), {
    args: ['a', '--json', '--', '--include'],
    include: ['g/**'],
    exclude: ['x'],
  });
});
