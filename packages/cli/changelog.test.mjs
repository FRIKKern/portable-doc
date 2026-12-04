// SPDX-License-Identifier: Apache-2.0
// changelog <folder> --since <ref> writes what changed across a folder of docs between two commits:
// docs added, removed and renamed, and each changed doc's sections and words. Each repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-changelog-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git that changelog spawns inherits these: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['changelog', ...args], io);
  return r;
}

const h = (id, text) => ({ type: 'heading', level: 2, id, text });
const p = (text) => ({ type: 'paragraph', text });

// A release tagged v1.0, then one commit that adds faq.json, removes old.json, renames setup.json with git mv,
// retitles, adds and removes sections in guide.json, and only re-indents plain.json with its keys reordered.
const repo = path.join(tmp, 'repo');
const docs = path.join(repo, 'docs');
fs.mkdirSync(path.join(docs, 'guides'), { recursive: true });
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
const put = (name, doc, indent) => fs.writeFileSync(path.join(docs, name), JSON.stringify(doc, null, indent));
git('init', '-q');
put('guide.json', { title: 'Guide', blocks: [h('install', 'Install'), p('Run the installer once.'), h('use', 'Use it'), p('Open the app.'), h('old', 'Old notes'), p('Gone soon.')] });
put('old.json', { blocks: [p('This page goes away.')] });
put('setup.json', { blocks: [h('a', 'Setup steps'), p('Plug the cable in and wait for the light to blink twice.')] });
put('plain.json', { title: 'Plain', blocks: [p('Nothing new here.')] });
git('add', '.');
git('commit', '-q', '-m', 'First release');
git('tag', 'v1.0');
put('guide.json', { title: 'Guide', blocks: [h('install', 'Installation'), p('Run the installer once, then restart.'), h('use', 'Use it'), p('Open the app.'), h('up', 'Upgrading'), p('Get the new version.')] });
put('faq.json', { blocks: [p('Questions.')] });
git('rm', '-q', 'docs/old.json');
git('mv', 'docs/setup.json', 'docs/guides/setup.json');
put('plain.json', { blocks: [p('Nothing new here.')], title: 'Plain' }, 4);
git('add', '.');
git('commit', '-q', '-m', 'Next');

const GUIDE = { path: 'guide.json', sections: { added: ['Upgrading'], removed: ['Old notes'], retitled: [{ from: 'Install', to: 'Installation' }] }, words: { added: 9, removed: 6 } };

test('--format json puts each doc under its group, a changed doc with its sections and words; a re-indent only is unchanged', async () => {
  const r = await call([docs, '--since', 'v1.0', '--format', 'json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { added: ['faq.json'], removed: ['old.json'], renamed: [{ from: 'setup.json', to: 'guides/setup.json' }], changed: [GUIDE] });
});

test('--format markdown gives the list for a pull request, totals first', async () => {
  const r = await call([docs, '--since', 'v1.0', '--format', 'markdown']);
  assert.equal(r.status, 0, r.stderr);
  const want = `# Changes since v1.0

1 added, 1 removed, 1 renamed, 1 changed; words +9 -6 in the changed docs.

## Added

### faq.json

## Removed

### old.json

## Renamed

### setup.json → guides/setup.json

## Changed

### guide.json

- Words: +9 -6
- Section added: Upgrading
- Section removed: Old notes
- Section retitled: Install → Installation
`;
  assert.equal(r.stdout.trimEnd(), want.trimEnd());
});

test('the default writes the changelog doc, and -o writes it to a file', async () => {
  const r = await call([docs, '--since', 'v1.0', '--until', 'HEAD']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.title, 'Changes since v1.0 to HEAD');
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'heading' && b.level === 2).map((b) => b.text), ['Added', 'Removed', 'Renamed', 'Changed']);
  assert.deepEqual(doc.blocks.at(-1).items.map((i) => i.text), ['Words: +9 -6', 'Section added: Upgrading', 'Section removed: Old notes', 'Section retitled: Install → Installation']);
  const out = path.join(tmp, 'out', 'changes.json');
  const w = await call([docs, '--since', 'v1.0', '--until', 'HEAD', '-o', out]);
  assert.equal(w.status, 0, w.stderr);
  assert.equal(w.stdout, '');
  assert.equal(fs.readFileSync(out, 'utf8'), r.stdout);
});

test('no change since the ref says so', async () => {
  const r = await call([docs, '--since', 'HEAD', '--format', 'json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { added: [], removed: [], renamed: [], changed: [] });
  assert.match((await call([docs, '--since', 'HEAD', '--format', 'markdown'])).stdout, /No doc changed\./);
});

test('outside git, an unknown ref, a missing --since or an unknown format exits 2', async () => {
  const outside = path.join(tmp, 'plain-folder');
  fs.mkdirSync(outside);
  const cases = [
    [[outside, '--since', 'HEAD'], /not in a git repository/],
    [[docs, '--since', 'v9.9'], /--since v9\.9: no such commit/],
    [[docs, '--since', 'v1.0', '--until', 'nope'], /--until nope: no such commit/],
    [[docs], /give the commit to compare from with --since/],
    [[docs, '--since', 'v1.0', '--format', 'html'], /--format takes doc, markdown or json/],
    [[path.join(docs, 'guide.json'), '--since', 'v1.0'], /is not a folder/],
  ];
  for (const [args, words] of cases) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, words);
    assert.equal(r.stdout, '');
  }
});
