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

/** Every file under `dir` but .git, with its text. */
function snapshot(dir) {
  const out = {};
  const walk = (at) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true })) {
      if (e.name === '.git') continue;
      const full = path.join(at, e.name);
      if (e.isDirectory()) walk(full);
      else out[path.relative(dir, full)] = fs.readFileSync(full, 'utf8');
    }
  };
  walk(dir);
  return out;
}

/** Each relative link address in every doc under `dir` that names no file. */
function deadLinks(dir) {
  const dead = [];
  for (const [file, text] of Object.entries(snapshot(dir))) {
    for (const b of JSON.parse(text).blocks) {
      for (const c of b.content ?? []) {
        const href = c.marks?.[0]?.href;
        if (href && !fs.existsSync(path.resolve(dir, path.dirname(file), href.replace(/#.*$/, '')))) dead.push(`${file}: ${href}`);
      }
    }
  }
  return dead;
}

/** A git repo: guide/ with an index, 01-intro, 02-setup, new-guide and a numbered folder 05-more, and notes.json outside. */
function repo(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rename-number-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const at = (name) => path.join(dir, name);
  const put = (name, doc) => (fs.mkdirSync(path.dirname(at(name)), { recursive: true }), fs.writeFileSync(at(name), JSON.stringify(doc)));
  put('guide/index.json', { title: 'Guide', blocks: [link('./01-intro.json'), link('./new-guide.json'), link('./02-setup.json')] });
  put('guide/01-intro.json', { title: 'Intro', blocks: [link('./02-setup.json#ports'), link('./new-guide.json')] });
  put('guide/02-setup.json', { title: 'Setup', blocks: [link('./01-intro.json')] });
  put('guide/new-guide.json', { title: 'Zebra', blocks: [link('./02-setup.json')] });
  put('guide/05-more/deep.json', { title: 'Deep', blocks: [link('../02-setup.json')] });
  put('notes.json', { title: 'Notes', blocks: [link('./guide/02-setup.json#ports'), link('guide/05-more/deep.json'), wiki('02-setup')] });
  git(dir, ['init', '-q']);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'docs']);
  return { dir, at };
}

const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

test('rename --number numbers a folder in its index order, keeping each name, with git mv, and rewrites every link', async (t) => {
  const { dir, at } = repo(t);
  const r = await call(['rename', at('guide'), '--number', '--root', dir, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const name = (f) => path.relative('.', at(f));
  assert.deepEqual(JSON.parse(r.stdout).files, [
    ['guide/new-guide.json', 'guide/02-new-guide.json'],
    ['guide/02-setup.json', 'guide/03-setup.json'],
    ['guide/05-more/deep.json', 'guide/04-more/deep.json'],
  ].map(([from, to]) => ({ from: name(from), to: name(to) })));
  assert.deepEqual(fs.readdirSync(at('guide')).sort(), ['01-intro.json', '02-new-guide.json', '03-setup.json', '04-more', 'index.json']);
  assert.deepEqual(read(at('guide/index.json')).blocks.map((b) => b.content[0].marks[0].href), ['./01-intro.json', './02-new-guide.json', './03-setup.json']);
  assert.deepEqual(read(at('guide/01-intro.json')).blocks.map((b) => b.content[0].marks[0].href), ['./03-setup.json#ports', './02-new-guide.json']);
  assert.equal(read(at('guide/04-more/deep.json')).blocks[0].content[0].marks[0].href, '../03-setup.json');
  const notes = read(at('notes.json')).blocks;
  assert.deepEqual(notes.slice(0, 2).map((b) => b.content[0].marks[0].href), ['./guide/03-setup.json#ports', 'guide/04-more/deep.json']);
  assert.equal(notes[2].content[0].target, '03-setup');
  assert.deepEqual(deadLinks(dir), []);
  // git saw moves, not a delete and a new file.
  const staged = git(dir, ['status', '--porcelain']).stdout;
  assert.match(staged, /^R. guide\/02-setup\.json -> guide\/03-setup\.json$/m);
  assert.match(staged, /^R. guide\/05-more\/deep\.json -> guide\/04-more\/deep\.json$/m);
});

test('rename --number --width 3 gives 001-, and --dry-run lists the renames and writes nothing', async (t) => {
  const { dir, at } = repo(t);
  const before = snapshot(dir);
  const dry = await call(['rename', at('guide'), '--number', '--width', '3', '--root', dir, '--dry-run']);
  assert.equal(dry.status, 0, dry.stderr);
  assert.deepEqual(snapshot(dir), before);
  assert.ok(dry.stdout.startsWith(`${at('guide')}: numbered (dry run)\n`), dry.stdout);
  assert.ok(dry.stdout.includes(`  ${path.relative('.', at('guide/01-intro.json'))} -> ${path.relative('.', at('guide/001-intro.json'))}\n`), dry.stdout);
  const r = await call(['rename', at('guide'), '--number', '--width', '3', '--root', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(at('guide')).sort(), ['001-intro.json', '002-new-guide.json', '003-setup.json', '004-more', 'index.json']);
  assert.deepEqual(deadLinks(dir), []);
});

test('without an index, numbered docs keep their order and the rest follow by title', async (t) => {
  const { dir, at } = repo(t);
  fs.rmSync(at('guide/index.json'));
  const r = await call(['rename', at('guide'), '--number', '--root', dir, '--json']);
  assert.equal(r.status, 0, r.stderr);
  // 01-intro, 02-setup, then 05-more by its number, then Zebra (new-guide) by title.
  assert.deepEqual(fs.readdirSync(at('guide')).sort(), ['01-intro.json', '02-setup.json', '03-more', '04-new-guide.json']);
  assert.deepEqual(deadLinks(dir), []);
});

test('a rename waits for the file whose name it takes, and a swap goes through a spare name', async (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rename-number-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const at = (name) => path.join(dir, name);
  const put = (name, doc) => fs.writeFileSync(at(name), JSON.stringify(doc));
  // notes.json comes first, so it takes 01-notes.json, which must move on to 02-notes.json before it.
  put('index.json', { title: 'Index', blocks: [link('./notes.json'), link('./01-notes.json'), link('./04-b.json'), link('./03-b.json')] });
  put('notes.json', { title: 'New notes', blocks: [link('./01-notes.json')] });
  put('01-notes.json', { title: 'Old notes', blocks: [link('./notes.json')] });
  put('03-b.json', { title: 'B three', blocks: [] });
  put('04-b.json', { title: 'B four', blocks: [link('./03-b.json')] });
  const r = await call(['rename', dir, '--number', '--root', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['01-notes.json', '02-notes.json', '03-b.json', '04-b.json', 'index.json']);
  assert.equal(read(at('01-notes.json')).title, 'New notes');
  assert.equal(read(at('02-notes.json')).title, 'Old notes');
  assert.equal(read(at('03-b.json')).title, 'B four');
  assert.equal(read(at('04-b.json')).title, 'B three');
  assert.equal(read(at('01-notes.json')).blocks[0].content[0].marks[0].href, './02-notes.json');
  assert.equal(read(at('03-b.json')).blocks[0].content[0].marks[0].href, './04-b.json');
  assert.deepEqual(deadLinks(dir), []);
});

test('--width needs --number, and --number one folder alone', async (t) => {
  const { dir, at } = repo(t);
  assert.match((await call(['rename', at('guide'), at('x'), '--width', '3'])).stderr, /--width goes with --number/);
  assert.match((await call(['rename', at('guide'), at('x'), '--number'])).stderr, /--number takes one folder/);
  assert.match((await call(['rename', at('notes.json'), '--number'])).stderr, /--number takes one folder/);
});
