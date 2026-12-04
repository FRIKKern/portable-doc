// SPDX-License-Identifier: Apache-2.0
// merge-file as a git merge driver: in a throwaway repo whose config hook install --merge-driver wrote, branches that
// edit different blocks of one doc merge cleanly, and a real clash becomes a Merge conflict callout, not broken JSON.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-merge-file-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });
const bin = fileURLToPath(new URL('./bin/portable-doc.mjs', import.meta.url));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const h = (id, text) => ({ type: 'heading', level: 2, id, text });
const p = (id, text) => ({ type: 'paragraph', id, text });
const BASE = { title: 'Guide', blocks: [h('install', 'Install'), p('run', 'Run the installer.'), h('use', 'Use it'), p('open', 'Open the app.')] };
const edit = (doc, id, text) => ({ ...doc, blocks: doc.blocks.map((b) => (b.id === id ? { ...b, text } : b)) });
const insert = (doc, afterId, block) => ({ ...doc, blocks: doc.blocks.flatMap((b) => (b.id === afterId ? [b, block] : [b])) });

let n = 0;
/** A repo with guide.json at BASE on main (the driver set by hook install), `theirs` on a branch, `ours` on main, then git merge: { status, doc, text }. */
async function gitMerge(ours, theirs) {
  const repo = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(repo);
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
  // One line per doc, so a plain text merge of any two edits would clash.
  const put = (doc) => fs.writeFileSync(path.join(repo, 'guide.json'), `${JSON.stringify(doc)}\n`);
  git('init', '-q', '-b', 'main');
  const home = process.cwd();
  process.chdir(repo);
  try {
    const r = await call(['hook', 'install', '--merge-driver']);
    assert.equal(r.status, 0, r.stderr);
  } finally {
    process.chdir(home);
  }
  assert.equal(git('config', 'merge.portable-doc.driver').trim(), 'npx portable-doc merge-file %O %A %B --marker-size %L');
  // The same driver line, run with this checkout's portable-doc rather than npx.
  git('config', 'merge.portable-doc.driver', `${JSON.stringify(process.execPath)} ${JSON.stringify(bin)} merge-file %O %A %B --marker-size %L`);
  fs.writeFileSync(path.join(repo, '.gitattributes'), '*.json merge=portable-doc\n');
  put(BASE);
  git('add', '.');
  git('commit', '-qm', 'base');
  git('switch', '-qc', 'theirs');
  put(theirs);
  git('commit', '-qam', 'theirs');
  git('switch', '-q', 'main');
  put(ours);
  git('commit', '-qam', 'ours');
  const status = spawnSync('git', ['-C', repo, 'merge', '-q', '--no-edit', 'theirs'], { encoding: 'utf8' }).status;
  const text = fs.readFileSync(path.join(repo, 'guide.json'), 'utf8');
  return { status, text, doc: JSON.parse(text) };
}

test('branches that edit two different sections merge with exit 0, both edits kept', async () => {
  const r = await gitMerge(edit(BASE, 'run', 'Run the installer twice.'), edit(BASE, 'open', 'Open the app from the dock.'));
  assert.equal(r.status, 0, r.text);
  assert.deepEqual(r.doc, edit(edit(BASE, 'run', 'Run the installer twice.'), 'open', 'Open the app from the dock.'));
});

test('one paragraph edited differently on both sides gives one Merge conflict callout with both versions, and exit 1', async () => {
  const r = await gitMerge(edit(BASE, 'run', 'Run it once.'), edit(BASE, 'run', 'Run it as admin.'));
  assert.notEqual(r.status, 0);
  const callouts = r.doc.blocks.filter((b) => b.type === 'callout');
  assert.equal(callouts.length, 1);
  const [c] = callouts;
  assert.equal(c.tone, 'warning');
  assert.equal(c.title, 'Merge conflict');
  assert.deepEqual(c.slots.body.map((b) => b.text ?? b.content[0].value), ['Ours:', 'Run it once.', 'Theirs:', 'Run it as admin.']);
  assert.equal(r.doc.blocks.indexOf(c), 1);
  const merged = await call(['validate', path.join(tmp, `repo-${n - 1}`, 'guide.json')]);
  assert.equal(merged.status, 0, merged.stderr);
});

test('a block added on each side at one place keeps both, ours first', async () => {
  const r = await gitMerge(insert(BASE, 'run', p('ours', 'Restart.')), insert(BASE, 'run', p('theirs', 'Log in.')));
  assert.equal(r.status, 0, r.text);
  assert.deepEqual(r.doc.blocks.map((b) => b.id), ['install', 'run', 'ours', 'theirs', 'use', 'open']);
});

test('a block removed on one side and unchanged on the other is removed; title changes on one side are taken', async () => {
  const removed = { ...BASE, blocks: BASE.blocks.filter((b) => b.id !== 'open') };
  const r = await gitMerge(removed, { ...BASE, title: 'Handbook' });
  assert.equal(r.status, 0, r.text);
  assert.deepEqual(r.doc, { ...removed, title: 'Handbook' });
});

test('a merge whose result would not validate leaves ours unchanged and exits 1', async () => {
  const dir = path.join(tmp, 'invalid');
  fs.mkdirSync(dir);
  const put = (name, doc) => (fs.writeFileSync(path.join(dir, name), JSON.stringify(doc)), path.join(dir, name));
  // Both sides add a block with the id "new" at different places: the result would repeat it.
  const files = [put('base.json', BASE), put('ours.json', insert(BASE, 'install', p('new', 'Ours.'))), put('theirs.json', insert(BASE, 'use', p('new', 'Theirs.')))];
  const before = fs.readFileSync(files[1], 'utf8');
  const r = await call(['merge-file', ...files]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /would not validate: duplicate_block_id/);
  assert.match(r.stderr, /ours\.json left as it was/);
  assert.equal(fs.readFileSync(files[1], 'utf8'), before);
});
