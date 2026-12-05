// SPDX-License-Identifier: Apache-2.0
// publish --clean: a file an earlier publish wrote, and this one does not, is deleted (and a folder it leaves
// empty), from the record publish keeps in the site folder; a file it never wrote, or reached through a symlink, stays.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

const doc = (title, words) => ({ title, blocks: [{ id: 'p', type: 'paragraph', content: [{ type: 'text', value: words }] }] });

// Three synthetic docs, one in a subfolder.
function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-clean-')));
  made.push(dir);
  fs.mkdirSync(path.join(dir, 'src/guide'), { recursive: true });
  put(dir, 'setup', doc('Setup', 'Bring a rope.'));
  put(dir, 'fuel', doc('Fuel', 'Diesel on the north quay.'));
  put(dir, 'guide/tides', doc('Tides', 'Twice a day.'));
  return dir;
}
const put = (dir, name, d) => fs.writeFileSync(path.join(dir, 'src', `${name}.json`), JSON.stringify(d));
const has = (dir, rel) => fs.existsSync(path.join(dir, rel));

async function publish(dir, ...more) {
  const r = { stdout: '', stderr: '' };
  const was = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(['publish', 'src', '--to', 'mkdocs', '-o', 'site', ...more], { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  } finally {
    process.chdir(was);
  }
  return r;
}

test('--clean deletes a renamed doc\'s old page and the folder it leaves empty, keeps the new page and a hand-added file', async () => {
  const dir = folder();
  assert.equal((await publish(dir)).status, 0);
  assert.ok(has(dir, 'site/docs/guide/tides.md'));
  fs.writeFileSync(path.join(dir, 'site/docs/extra.css'), 'body { color: navy; }\n'); // the team's own file
  fs.renameSync(path.join(dir, 'src/guide/tides.json'), path.join(dir, 'src/tides.json'));
  const r = await publish(dir, '--clean');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(has(dir, 'site/docs/tides.md'));
  assert.equal(has(dir, 'site/docs/guide/tides.md'), false);
  assert.equal(has(dir, 'site/docs/guide'), false, 'the folder left empty goes too');
  assert.match(r.stderr, /guide\/tides\.md: deleted/);
  assert.equal(fs.readFileSync(path.join(dir, 'site/docs/extra.css'), 'utf8'), 'body { color: navy; }\n');
  assert.ok(has(dir, 'site/docs/setup.md') && has(dir, 'site/docs/fuel.md') && has(dir, 'site/mkdocs.yml'));
  // The record no longer names the deleted page, so the next --clean has nothing to do.
  assert.equal(Object.hasOwn(JSON.parse(fs.readFileSync(path.join(dir, 'site/.portable-doc-publish'), 'utf8')).files, 'docs/guide/tides.md'), false);
  const again = await publish(dir, '--clean');
  assert.equal(again.status, 0, again.stderr);
  assert.doesNotMatch(again.stderr, /deleted/);
});

test('--clean --dry-run lists the stale page and deletes nothing', async () => {
  const dir = folder();
  assert.equal((await publish(dir)).status, 0);
  fs.rmSync(path.join(dir, 'src/fuel.json'));
  const r = await publish(dir, '--clean', '--dry-run');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^would delete site\/docs\/fuel\.md$/m);
  assert.doesNotMatch(r.stdout, /would delete .*setup/);
  assert.ok(has(dir, 'site/docs/fuel.md'));
});

test('--clean with no record of an earlier publish deletes nothing and says so', async () => {
  const dir = folder();
  fs.mkdirSync(path.join(dir, 'site/docs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'site/docs/old.md'), '# Old\n');
  const r = await publish(dir, '--clean');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /no record of an earlier publish there, so --clean deletes nothing/);
  assert.ok(has(dir, 'site/docs/old.md'));
});

test('--clean does not follow a symlink in the site folder, nor delete a page changed since it was written', async () => {
  const dir = folder();
  assert.equal((await publish(dir)).status, 0);
  // docs/guide becomes a symlink to a folder outside the site holding a tides.md of the same bytes.
  const elsewhere = path.join(dir, 'elsewhere');
  fs.mkdirSync(elsewhere);
  fs.copyFileSync(path.join(dir, 'site/docs/guide/tides.md'), path.join(elsewhere, 'tides.md'));
  fs.rmSync(path.join(dir, 'site/docs/guide'), { recursive: true });
  fs.symlinkSync(elsewhere, path.join(dir, 'site/docs/guide'), 'dir');
  fs.rmSync(path.join(dir, 'src/guide/tides.json'));
  // fuel.md is edited by hand after publish wrote it.
  fs.appendFileSync(path.join(dir, 'site/docs/fuel.md'), '\nA hand note.\n');
  fs.rmSync(path.join(dir, 'src/fuel.json'));
  const r = await publish(dir, '--clean');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(has(elsewhere, 'tides.md'), 'nothing through the symlink is deleted');
  assert.ok(fs.lstatSync(path.join(dir, 'site/docs/guide')).isSymbolicLink());
  assert.ok(has(dir, 'site/docs/fuel.md'));
  assert.match(r.stderr, /fuel\.md: changed since publish wrote it; not deleted/);
});

test('--clean does not go with --watch', async () => {
  const dir = folder();
  const r = await publish(dir, '--clean', '--watch');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--clean goes with a one-time publish/);
});
