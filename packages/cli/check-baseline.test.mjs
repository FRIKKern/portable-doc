// SPDX-License-Identifier: Apache-2.0
// check --write-baseline and --baseline: a folder's problems recorded once are hidden after, by
// --gitlab's fingerprint, so a block moved down keeps its entry; only a new problem fails, a fixed
// entry is named and --prune-baseline drops it; portable-doc.json's baseline does what the flag
// does. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

/** A temp git root holding docs/a.json; each call runs the CLI from it. */
function repo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-baseline-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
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

const para = (id, text) => ({ id, type: 'paragraph', text });
// Three repeated-word problems, at /blocks/0, /blocks/1 and /blocks/2.
const BAD = [para('one', 'Moor the the boat.'), para('two', 'Check the the tide.'), para('three', 'Coil the the rope.')];
const write = (dir, blocks, text = (doc) => JSON.stringify(doc)) => fs.writeFileSync(path.join(dir, 'docs/a.json'), text({ title: 'Harbour', blocks }));
const fingerprintsOf = async (dir) => JSON.parse((await call(dir, ['check', 'docs', '--gitlab', '--no-config'])).stdout);

test('a baseline hides its problems by fingerprint, fails only on new ones and prunes fixed entries', async () => {
  const dir = repo();
  write(dir, BAD);
  let r = await call(dir, ['check', 'docs', '--write-baseline', 'base.json', '--no-config']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^lint: 0 problems$/m);
  assert.match(r.stdout, /^baseline: 3 hidden, written to base.json$/m);
  const base = JSON.parse(fs.readFileSync(path.join(dir, 'base.json'), 'utf8'));
  // Each entry is { file, check, rule, path, fingerprint }, the fingerprint --gitlab's.
  const issues = await fingerprintsOf(dir);
  assert.deepEqual(base, BAD.map((_, i) => ({ file: 'docs/a.json', check: 'lint', rule: 'repeated-word', path: `/blocks/${i}`, fingerprint: issues[i].fingerprint })));

  r = await call(dir, ['check', 'docs', '--baseline', 'base.json', '--no-config']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^baseline: 3 hidden$/m);
  // --format compact lists only new problems, none here, with the baseline line on stderr.
  r = await call(dir, ['check', 'docs', '--baseline', 'base.json', '--no-config', '--format', 'compact']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /^baseline: 3 hidden$/m);

  // The doc reformatted so each block starts lines further down: the lines move, the entries hold.
  write(dir, BAD, (doc) => `\n\n\n${JSON.stringify(doc, null, 4)}\n`);
  const moved = await fingerprintsOf(dir);
  assert.notDeepEqual(moved.map((i) => i.location.lines.begin), issues.map((i) => i.location.lines.begin));
  r = await call(dir, ['check', 'docs', '--baseline', 'base.json', '--no-config']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^baseline: 3 hidden$/m);

  // A new problem fails, and is the only one listed.
  write(dir, [...BAD, para('four', 'Tie the the knot.')]);
  r = await call(dir, ['check', 'docs', '--baseline', 'base.json', '--no-config']);
  assert.equal(r.status, 1);
  assert.deepEqual(r.stdout.split('\n').filter((l) => l.startsWith('docs/')), ['docs/a.json: lint repeated-word at /blocks/3: "the the" has the word twice in a row; remove one']);
  assert.match(r.stdout, /^lint: 1 problem$/m);
  r = await call(dir, ['check', 'docs', '--baseline', 'base.json', '--no-config', '--json']);
  const json = JSON.parse(r.stdout);
  assert.equal(json.baselined, 3);
  assert.deepEqual(json.problems.map((p) => p.path), ['/blocks/3']);
  assert.deepEqual(json.fixed, []);

  // One fixed: named, still passing; --prune-baseline drops its entry.
  write(dir, [BAD[0], para('two', 'Check the tide.'), BAD[2]]);
  r = await call(dir, ['check', 'docs', '--baseline', 'base.json', '--no-config']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^docs\/a.json: lint repeated-word at \/blocks\/1: fixed; --prune-baseline drops it from the baseline$/m);
  assert.match(r.stdout, /^baseline: 2 hidden, 1 fixed$/m);
  r = await call(dir, ['check', 'docs', '--baseline', 'base.json', '--prune-baseline', '--no-config']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^baseline: 2 hidden, 1 fixed and pruned$/m);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'base.json'), 'utf8')).map((e) => e.path), ['/blocks/0', '/blocks/2']);
  r = await call(dir, ['check', 'docs', '--baseline', 'base.json', '--no-config']);
  assert.match(r.stdout, /^baseline: 2 hidden$/m);
});

test("portable-doc.json's baseline does what --baseline does, and the baseline is never checked as a doc", async () => {
  const dir = repo();
  write(dir, BAD);
  assert.equal((await call(dir, ['check', 'docs', '--write-baseline', 'docs/base.json'])).status, 0);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ baseline: 'docs/base.json' }));
  let r = await call(dir, ['check', 'docs']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^validate: 0 problems$/m);
  assert.match(r.stdout, /^baseline: 3 hidden$/m);
  r = await call(dir, ['check', 'docs', '--no-config']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^lint: 3 problems$/m);
});

test('a baseline that is missing or not a list, one given with --write-baseline, or one over a checked doc is exit 2', async () => {
  const dir = repo();
  write(dir, BAD);
  fs.writeFileSync(path.join(dir, 'bad.json'), '{"fingerprint": "x"}');
  for (const args of [['--baseline', 'gone.json'], ['--baseline', 'bad.json'], ['--baseline', 'bad.json', '--write-baseline', 'b.json'], ['--prune-baseline'], ['--prune-baseline', '--write-baseline', 'b.json'], ['--write-baseline', 'docs/a.json']]) {
    const r = await call(dir, ['check', 'docs', '--no-config', ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.ok(r.stderr, args.join(' '));
  }
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'docs/a.json'), 'utf8')).title, 'Harbour', 'the doc is left as it was');
});
