// SPDX-License-Identifier: Apache-2.0
// rename <folder> --number: each doc (and each numbered subfolder) gets 01-, 02-, ... in reading order, links follow.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const link = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'See', marks: [{ type: 'link', href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });
const git = (dir, args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: dir, encoding: 'utf8' });

/** A temp folder holding `files` (name to doc), its real path. */
function folder(t, files) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rename-number-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, doc] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  }
  return dir;
}

/** Every file under `dir` but .git, with its text. */
function snapshot(dir) {
  const out = {};
  const walk = (at) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true })) {
      if (e.name === '.git') continue;
      if (e.isDirectory()) walk(path.join(at, e.name));
      else out[path.relative(dir, path.join(at, e.name))] = fs.readFileSync(path.join(at, e.name), 'utf8');
    }
  };
  walk(dir);
  return out;
}

const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
const hrefs = (doc) => doc.blocks.flatMap((b) => b.content.map((c) => (c.type === 'wikilink' ? `[[${c.target}]]` : c.marks[0].href)));

/** Each relative address in each doc under `dir` names a file that is there; a [[wikilink]] names a doc's file name. */
function dead(dir) {
  const files = Object.keys(snapshot(dir)).filter((f) => f.endsWith('.json'));
  const bases = new Set(files.map((f) => path.basename(f, '.json')));
  return files.flatMap((f) => hrefs(read(dir, f)).filter((h) => (h.startsWith('[[') ? !bases.has(h.slice(2, -2)) : !fs.existsSync(path.resolve(path.dirname(path.join(dir, f)), h.replace(/#.*$/, ''))))).map((h) => `${f}: ${h}`));
}

/** docs/: 01-intro, 02-setup and the new new-guide, which index.json orders intro, new-guide, setup; a numbered subfolder. */
const DOCS = {
  'docs/index.json': { title: 'Docs', blocks: [link('./01-intro.json'), link('new-guide.json'), link('./02-setup.json#ports')] },
  'docs/01-intro.json': { title: 'Intro', blocks: [link('./02-setup.json#ports'), wiki('02-setup'), link('./07-more/a.json')] },
  'docs/02-setup.json': { title: 'Setup', blocks: [link('./new-guide.json'), link('../readme.json')] },
  'docs/new-guide.json': { title: 'New guide', blocks: [link('./01-intro.json'), wiki('new-guide')] },
  'docs/07-more/a.json': { title: 'A', blocks: [link('../02-setup.json'), link('./b.json')] },
  'docs/07-more/b.json': { title: 'B', blocks: [link('./a.json')] },
  'readme.json': { title: 'Readme', blocks: [link('./docs/02-setup.json'), wiki('02-setup'), link('docs/07-more/b.json')] },
};

test('rename --number renumbers docs and numbered folders in reading order, with git mv, and rewrites every link', async (t) => {
  const dir = folder(t, DOCS);
  git(dir, ['init', '-q']);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'docs']);
  const r = await call(['rename', path.join(dir, 'docs'), '--number', '--root', dir, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const name = (f) => path.relative('.', path.join(dir, f));
  assert.deepEqual(JSON.parse(r.stdout).files, [
    ['docs/new-guide.json', 'docs/02-new-guide.json'],
    ['docs/02-setup.json', 'docs/03-setup.json'],
    ['docs/07-more/a.json', 'docs/04-more/a.json'],
    ['docs/07-more/b.json', 'docs/04-more/b.json'],
  ].map(([from, to]) => ({ from: name(from), to: name(to) })));
  assert.deepEqual(Object.keys(snapshot(dir)).sort(), ['docs/01-intro.json', 'docs/02-new-guide.json', 'docs/03-setup.json', 'docs/04-more/a.json', 'docs/04-more/b.json', 'docs/index.json', 'readme.json']);
  assert.deepEqual(hrefs(read(dir, 'docs/index.json')), ['./01-intro.json', '02-new-guide.json', './03-setup.json#ports']);
  assert.deepEqual(hrefs(read(dir, 'docs/01-intro.json')), ['./03-setup.json#ports', '[[03-setup]]', './04-more/a.json']);
  assert.deepEqual(hrefs(read(dir, 'docs/02-new-guide.json')), ['./01-intro.json', '[[02-new-guide]]']);
  assert.deepEqual(hrefs(read(dir, 'docs/04-more/a.json')), ['../03-setup.json', './b.json']);
  assert.deepEqual(hrefs(read(dir, 'readme.json')), ['./docs/03-setup.json', '[[03-setup]]', 'docs/04-more/b.json']);
  assert.deepEqual(dead(dir), []);
  // git saw moves, not a delete and a new file.
  const status = git(dir, ['status', '--porcelain']).stdout;
  assert.match(status, /^R. +docs\/02-setup\.json -> docs\/03-setup\.json$/m, status);
  assert.match(status, /^R. +docs\/07-more\/b\.json -> docs\/04-more\/b\.json$/m, status);
  // A second run finds the folder in order.
  const again = await call(['rename', path.join(dir, 'docs'), '--number', '--root', dir]);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /already numbered in reading order/);
});

test('rename --number --width 3 gives 001-, and with no index.json keeps the number order, then titles', async (t) => {
  const dir = folder(t, { '2-b.json': { title: 'B', blocks: [link('./10-c.json')] }, '10-c.json': { title: 'C', blocks: [link('./zed.json')] }, 'zed.json': { title: 'Alpha', blocks: [link('./2-b.json')] }, 'yak.json': { title: 'Beta', blocks: [] } });
  const r = await call(['rename', dir, '--number', '--width', '3', '--root', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(Object.keys(snapshot(dir)).sort(), ['001-b.json', '002-c.json', '003-zed.json', '004-yak.json']);
  assert.deepEqual(hrefs(read(dir, '001-b.json')), ['./002-c.json']);
  assert.deepEqual(dead(dir), []);
});

test('rename --number --dry-run lists the renames and writes nothing', async (t) => {
  const dir = folder(t, DOCS);
  const before = snapshot(dir);
  const r = await call(['rename', path.join(dir, 'docs'), '--number', '--root', dir, '--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /4 files renumbered \(dry run\)/);
  assert.match(r.stdout, /02-setup\.json -> .*03-setup\.json/);
  assert.match(r.stdout, /readme\.json: \/blocks\/0: \.\/docs\/02-setup\.json -> \.\/docs\/03-setup\.json/);
  assert.deepEqual(snapshot(dir), before);
});

test('rename --number orders its moves so none lands on a name still in use, a chain or a ring', async (t) => {
  const step = (title) => ({ title, blocks: [link('./index.json')] });
  // step -> 01-step -> 02-step -> 03-step: each one's new name is the next one's old.
  const chain = folder(t, { 'index.json': { title: 'I', blocks: [link('./step.json'), link('./01-step.json'), link('./02-step.json')] }, 'step.json': step('Zero'), '01-step.json': step('One'), '02-step.json': step('Two') });
  const r = await call(['rename', chain, '--number', '--root', chain]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(['01-step.json', '02-step.json', '03-step.json'].map((f) => read(chain, f).title), ['Zero', 'One', 'Two']);
  assert.deepEqual(hrefs(read(chain, 'index.json')), ['./01-step.json', './02-step.json', './03-step.json']);
  // 01-x and 02-x swap names: one goes aside first, and nothing is left there.
  const ring = folder(t, { 'index.json': { title: 'I', blocks: [link('./02-x.json'), link('./01-x.json')] }, '01-x.json': step('One'), '02-x.json': step('Two') });
  const s = await call(['rename', ring, '--number', '--root', ring]);
  assert.equal(s.status, 0, s.stderr);
  assert.deepEqual(Object.keys(snapshot(ring)).sort(), ['01-x.json', '02-x.json', 'index.json']);
  assert.deepEqual(['01-x.json', '02-x.json'].map((f) => read(ring, f).title), ['Two', 'One']);
  assert.deepEqual(hrefs(read(ring, 'index.json')), ['./01-x.json', './02-x.json']);
});

test('rename --number refuses a file, a name it would overwrite, and --width without it', async (t) => {
  const dir = folder(t, { 'b.json': { title: 'B', blocks: [] } });
  fs.writeFileSync(path.join(dir, '01-b.json'), 'not a doc');
  const before = snapshot(dir);
  const taken = await call(['rename', dir, '--number', '--root', dir]);
  assert.equal(taken.status, 2);
  assert.match(taken.stderr, /01-b\.json is there already/);
  assert.deepEqual(snapshot(dir), before);
  for (const args of [[path.join(dir, 'b.json'), '--number'], [dir, '--width', '3'], [dir, '--number', '--width', '7']]) {
    const r = await call(['rename', ...args, '--root', dir]);
    assert.equal(r.status, 2, args.join(' '));
  }
});
