// SPDX-License-Identifier: Apache-2.0
// portable-doc config for a doc: its folder's settings, each with the profile, shared file or
// portable-doc.json that set it; --check reads the file and exits 1 with the reader's message.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const made = [];
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

/** A temp git root holding `files`, each name to a JSON value; its real path. */
function repo(files) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'config-cmd-')));
  made.push(dir);
  fs.mkdirSync(path.join(dir, '.git'));
  for (const [name, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  }
  return dir;
}

/** main(args) run from `dir`. */
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

// The root file extends a shared file, which extends strict; the root gives reference/ its own budget.
const site = (extra = {}) =>
  repo({
    'shared/docs.json': { extends: 'strict', lint: { maxWords: 120 } },
    'portable-doc.json': { extends: './shared/docs.json', budget: { paths: { 'reference/': { docWords: 9000 } } }, ...extra },
    'reference/api.json': { title: 'API', blocks: [{ id: 'p', type: 'paragraph', text: 'Calls.' }] },
  });

test("a doc's settings are its folder's, each with the profile, shared file or portable-doc.json that set it", async () => {
  const dir = site();
  const r = await call(dir, ['config', 'reference/api.json']);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.split('\n');
  for (const want of [
    'lint.severity.heading-jump = "error"  (profile:strict)',
    'lint.maxWords = 120  (shared/docs.json)',
    'budget.paths.reference/.docWords = 9000  (portable-doc.json)',
  ])
    assert.ok(lines.includes(want), `no line ${want}\n${r.stdout}`);
  assert.ok(lines.some((l) => l.startsWith('lint.maxSentenceWords = ') && l.endsWith('  (default)')), r.stdout);
  assert.deepEqual(r.stdout, (await call(dir, ['config', 'reference'])).stdout);
});

test('--json rows carry each value with its source', async () => {
  const dir = site();
  const r = await call(dir, ['config', 'reference/api.json', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.file, 'portable-doc.json');
  const row = (key) => out.settings.find((s) => s.key === key);
  assert.deepEqual(row('lint.severity.heading-jump'), { key: 'lint.severity.heading-jump', value: 'error', source: 'profile:strict' });
  assert.deepEqual(row('lint.maxWords'), { key: 'lint.maxWords', value: 120, source: 'shared/docs.json' });
  assert.deepEqual(row('budget.paths.reference/.docWords'), { key: 'budget.paths.reference/.docWords', value: 9000, source: 'portable-doc.json' });
  assert.ok(out.settings.every((s) => Object.keys(s).join() === 'key,value,source'));
});

test('--check says a valid file is valid, exits 1 naming a bad key, and writes nothing', async () => {
  const good = await call(site(), ['config', '--check', 'reference/api.json']);
  assert.deepEqual([good.status, good.stdout, good.stderr], [0, 'portable-doc.json is valid\n', '']);
  const dir = site({ lnit: {} });
  const before = fs.readFileSync(path.join(dir, 'portable-doc.json'), 'utf8');
  const bad = await call(dir, ['config', '--check']);
  assert.equal(bad.status, 1);
  assert.equal(bad.stdout, '');
  assert.match(bad.stderr, /unknown key "lnit"/);
  assert.equal(fs.readFileSync(path.join(dir, 'portable-doc.json'), 'utf8'), before);
  // Without --check the same file is a usage error, as before.
  assert.equal((await call(dir, ['config'])).status, 2);
  const none = repo({ 'docs/a.json': { blocks: [] } });
  const empty = await call(none, ['config', '--check', 'docs']);
  assert.deepEqual([empty.status, empty.stdout], [0, 'no portable-doc.json in docs or above it; the defaults hold\n']);
  assert.equal((await call(none, ['config', '--check', '--json'])).status, 2);
});
