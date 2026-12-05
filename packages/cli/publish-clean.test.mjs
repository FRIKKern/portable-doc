// SPDX-License-Identifier: Apache-2.0
// publish --clean: a file the last publish wrote and this one does not (a renamed doc's old page) is deleted, from
// the record publish keeps in the site folder; a file it did not write, or one reached through a symlink, is not.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

const para = (id, value) => ({ id, type: 'paragraph', content: [{ type: 'text', value }] });
const put = (dir, name, doc) => {
  fs.mkdirSync(path.dirname(path.join(dir, 'src', `${name}.json`)), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', `${name}.json`), JSON.stringify(doc));
};

// Three synthetic docs, one in a subfolder, so renaming it out leaves that folder empty.
function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-clean-')));
  made.push(dir);
  put(dir, 'setup', { title: 'Setup', blocks: [para('p', 'Bring a rope.')] });
  put(dir, 'tides', { title: 'Tides', blocks: [para('p', 'Twice a day.')] });
  put(dir, 'harbour/fuel', { title: 'Fuel', blocks: [para('p', 'Diesel on the north quay.')] });
  return dir;
}
const rename = (dir, from, to) => {
  put(dir, to, JSON.parse(fs.readFileSync(path.join(dir, 'src', `${from}.json`), 'utf8')));
  fs.rmSync(path.join(dir, 'src', `${from}.json`));
};

async function publish(dir, ...more) {
  const r = { stdout: '', stderr: '' };
  const was = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(['publish', 'src', '--to', 'mkdocs', '-o', 'site', ...more], { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  } finally {
    process.chdir(was);
  }
  assert.equal(r.status, 0, r.stderr);
  return r;
}
const at = (dir, rel) => path.join(dir, 'site', rel);
const has = (dir, rel) => fs.existsSync(at(dir, rel));

test('--clean deletes a renamed doc\'s old page and its empty folder, keeps the new page and a hand-added file', async () => {
  const dir = folder();
  await publish(dir);
  assert.ok(has(dir, 'docs/harbour/fuel.md'));
  fs.writeFileSync(at(dir, 'docs/notes.md'), 'Our own page.\n');
  rename(dir, 'harbour/fuel', 'fuel');
  const r = await publish(dir, '--clean');
  assert.equal(has(dir, 'docs/harbour/fuel.md'), false);
  assert.equal(has(dir, 'docs/harbour'), false, 'the folder it left empty goes too');
  assert.ok(has(dir, 'docs/fuel.md'));
  assert.ok(has(dir, 'docs/setup.md') && has(dir, 'docs/tides.md'));
  assert.equal(fs.readFileSync(at(dir, 'docs/notes.md'), 'utf8'), 'Our own page.\n');
  assert.match(r.stdout, /harbour[/\\]fuel\.md: deleted/);
  const record = JSON.parse(fs.readFileSync(at(dir, '.portable-doc-publish'), 'utf8')).files;
  assert.equal(record['docs/harbour/fuel.md'], undefined);
  assert.ok(record['docs/fuel.md']);
});

test('without --clean the old page stays; --clean --dry-run lists it and deletes nothing', async () => {
  const dir = folder();
  await publish(dir);
  rename(dir, 'tides', 'tide-tables');
  await publish(dir);
  assert.ok(has(dir, 'docs/tides.md'), 'a plain publish leaves the old page');
  const r = await publish(dir, '--clean', '--dry-run');
  assert.match(r.stdout, /would delete \S*docs[/\\]tides\.md\n/);
  assert.doesNotMatch(r.stdout, /would delete \S*(setup|tide-tables)\.md/);
  assert.ok(has(dir, 'docs/tides.md'));
  await publish(dir, '--clean');
  assert.equal(has(dir, 'docs/tides.md'), false);
});

// A disk that folds letter case (the macOS and Windows default) reads docs/Moor.md and docs/moor.md as one file.
const foldsCase = (() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-case-'));
  made.push(dir);
  fs.writeFileSync(path.join(dir, 'Case'), '');
  return fs.existsSync(path.join(dir, 'case'));
})();

test('--clean keeps the page of a doc renamed only by letter case, on a disk that folds case', { skip: !foldsCase && 'the disk tells letter case apart' }, async () => {
  const dir = folder();
  put(dir, 'Moor', { title: 'Moor', blocks: [para('p', 'Two lines, bow and stern.')] });
  await publish(dir);
  fs.renameSync(path.join(dir, 'src', 'Moor.json'), path.join(dir, 'src', 'moor.json'));
  const r = await publish(dir, '--clean');
  assert.ok(has(dir, 'docs/moor.md'), 'the one copy of the page stays');
  assert.match(fs.readFileSync(at(dir, 'docs/moor.md'), 'utf8'), /bow and stern/);
  assert.doesNotMatch(r.stdout, /deleted/);
  const record = JSON.parse(fs.readFileSync(at(dir, '.portable-doc-publish'), 'utf8')).files;
  assert.ok(record['docs/moor.md']);
  assert.equal(record['docs/Moor.md'], undefined, 'the old name leaves the record');
});

test('with no record of a last publish --clean deletes nothing and says so', async () => {
  const dir = folder();
  fs.mkdirSync(at(dir, 'docs'), { recursive: true });
  fs.writeFileSync(at(dir, 'docs/old.md'), 'An old page.\n');
  const r = await publish(dir, '--clean');
  assert.match(r.stderr, /no record of a last publish; --clean deletes nothing/);
  assert.ok(has(dir, 'docs/old.md'));
});

test('--clean follows no symlink and keeps a page edited since publish wrote it', async () => {
  const dir = folder();
  await publish(dir);
  const outside = path.join(dir, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'keep.md'), 'Not the site\'s.\n');
  const hash = crypto.createHash('sha256').update('Not the site\'s.\n').digest('hex');
  fs.symlinkSync(outside, at(dir, 'docs/linked'), 'dir');
  fs.symlinkSync(path.join(outside, 'keep.md'), at(dir, 'docs/link.md'));
  // A record that lists both, as if publish had written them, and an escape up out of the site folder.
  const file = at(dir, '.portable-doc-publish');
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  Object.assign(record.files, { 'docs/linked/keep.md': hash, 'docs/link.md': hash, '../outside/keep.md': hash });
  fs.writeFileSync(file, JSON.stringify(record));
  fs.appendFileSync(at(dir, 'docs/setup.md'), 'A hand edit.\n');
  fs.rmSync(path.join(dir, 'src', 'setup.json'));
  const r = await publish(dir, '--clean');
  assert.ok(fs.existsSync(path.join(outside, 'keep.md')));
  assert.ok(fs.lstatSync(at(dir, 'docs/link.md')).isSymbolicLink());
  assert.ok(fs.lstatSync(at(dir, 'docs/linked')).isSymbolicLink());
  assert.ok(has(dir, 'docs/setup.md'));
  assert.match(r.stderr, /setup\.md: changed since publish wrote it; not deleted/);
  assert.doesNotMatch(r.stdout, /deleted/);
});

test('--clean goes without --watch and without a .zip', async () => {
  const dir = folder();
  for (const [more, words] of [[['--clean', '--watch'], /--clean goes without --watch/], [['--clean'], /a \.zip is written whole/]]) {
    const r = { stderr: '' };
    const was = process.cwd();
    process.chdir(dir);
    try {
      const args = words.source.includes('zip') ? ['publish', 'src', '--to', 'notion', '-o', 'site.zip', ...more] : ['publish', 'src', '--to', 'mkdocs', '-o', 'site', ...more];
      r.status = await main(args, { stdout: () => {}, stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
    } finally {
      process.chdir(was);
    }
    assert.equal(r.status, 2);
    assert.match(r.stderr, words);
  }
});
