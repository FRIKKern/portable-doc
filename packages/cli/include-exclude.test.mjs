// SPDX-License-Identifier: Apache-2.0
// --include and --exclude narrow one run's folder walk after portable-doc.json's exclude:
// check, stats and report read only the docs the globs let through, and a glob that matches
// nothing says so.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { parseArgs } from './shared.js';

const site = 'https://a.example';
// A bare address: lint's bare-url flags it, so check lists every doc it read.
const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: site, marks: [{ type: 'link', href: site }] }] }] };

/** A temp folder with a .git (the config search stops there), guides/a.json, guides/b.json, guides/old/d.json and api/c.json. */
function tree(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'include-exclude-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'guides', 'old'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'api'));
  for (const name of ['guides/a.json', 'guides/b.json', 'guides/old/d.json', 'api/c.json']) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return dir;
}

async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const slash = (f) => f.split(path.sep).join('/');
const sorted = (files) => [...new Set(files.map(slash))].sort();
// The docs check read: each one has a problem, so each is in the JSON list.
const checked = (r) => sorted(JSON.parse(r.stdout).map((p) => p.file));

test('--include and --exclude collect each value in order; other value flags stay once only', () => {
  const flags = { '--include': 'include=', '--exclude': 'exclude=', '--json': 'json' };
  assert.deepEqual(parseArgs(flags, ['a', '--include', 'x/**', '--include=y', '--exclude', 'z']).opts, { include: ['x/**', 'y'], exclude: ['z'] });
});

test('check --include keeps only the matching paths from the folder, and --exclude drops its matches', async () => {
  const dir = tree();
  const all = await call(dir, ['check', '.', '--json']);
  assert.deepEqual(checked(all), ['api/c.json', 'guides/a.json', 'guides/b.json', 'guides/old/d.json']);

  const guides = await call(dir, ['check', '.', '--json', '--include', 'guides/**']);
  assert.equal(guides.status, 1, guides.stderr);
  assert.deepEqual(checked(guides), ['guides/a.json', 'guides/b.json', 'guides/old/d.json']);
  assert.equal(guides.stderr, '');

  const noB = await call(dir, ['check', '.', '--json', '--include', 'guides/**', '--exclude', '**/b.json', '--exclude=guides/old']);
  assert.deepEqual(checked(noB), ['guides/a.json']);

  // Repeated, an include keeps what any of them matches; a folder name keeps what is under it.
  const two = await call(dir, ['check', '.', '--json', '--include', 'api', '--include', 'guides/?.json']);
  assert.deepEqual(checked(two), ['api/c.json', 'guides/a.json', 'guides/b.json']);

  // Case-sensitive: Guides is not guides.
  const cased = await call(dir, ['check', '.', '--json', '--include', 'Guides/**', '--include', 'api/**']);
  assert.deepEqual(checked(cased), ['api/c.json']);
  assert.match(cased.stderr, /^warning: --include "Guides\/\*\*" matches no file$/m);
});

test('a folder portable-doc.json skips stays skipped under --include', async () => {
  const dir = tree({ exclude: ['guides/old'] });
  const r = await call(dir, ['check', '.', '--json', '--include', 'guides/**']);
  assert.deepEqual(checked(r), ['guides/a.json', 'guides/b.json']);
  // The glob held only skipped files, so it matched none the walk found.
  const old = await call(dir, ['check', '.', '--json', '--include', 'guides/old/**', '--include', 'api/**']);
  assert.deepEqual(checked(old), ['api/c.json']);
  assert.match(old.stderr, /warning: --include "guides\/old\/\*\*" matches no file/);
});

test('a glob that matches nothing warns; a folder left empty is a usage error', async () => {
  const dir = tree();
  const none = await call(dir, ['check', '.', '--json', '--exclude', 'drafts/**']);
  assert.equal(none.status, 1);
  assert.equal(checked(none).length, 4);
  assert.equal(none.stderr, 'warning: --exclude "drafts/**" matches no file\n');

  const empty = await call(dir, ['check', '.', '--include', 'drafts/**']);
  assert.equal(empty.status, 2);
  assert.match(empty.stderr, /warning: --include "drafts\/\*\*" matches no file/);
  assert.match(empty.stderr, /no file in \. is left after --include and --exclude/);

  const changed = await call(dir, ['check', '--staged', '--include', 'guides/**']);
  assert.equal(changed.status, 2);
  assert.match(changed.stderr, /--include narrows a folder walk, so it cannot go with --staged/);
});

test('stats and report honour the same flags', async () => {
  const dir = tree();
  const stats = await call(dir, ['stats', '.', '--json', '--include', 'guides/**', '--exclude', '**/b.json']);
  assert.equal(stats.status, 0, stats.stderr);
  assert.deepEqual(sorted(JSON.parse(stats.stdout).docs.map((d) => d.file)), ['guides/a.json', 'guides/old/d.json']);

  const report = await call(dir, ['report', '.', '--json', '--exclude', 'guides']);
  assert.equal(report.status, 0, report.stderr);
  assert.deepEqual(sorted(JSON.parse(report.stdout).docs.map((d) => d.file)), ['api/c.json']);
});

test('the walking commands each take both flags', async () => {
  for (const name of ['check', 'lint', 'links', 'report', 'stats', 'words', 'tasks', 'graph', 'search']) {
    const { flags, usage } = await import(`./commands/${name}.js`);
    assert.equal(flags['--include'], 'include=', name);
    assert.equal(flags['--exclude'], 'exclude=', name);
    assert.match(usage, /^ {2}--include, --exclude <glob> /m, name);
  }
});
