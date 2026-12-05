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
const hrefs = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).blocks.flatMap((b) => (b.type === 'image' ? [b.src] : b.content.flatMap((c) => (c.marks ? [c.marks[0].href] : []))));
const git = (dir, args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: dir, encoding: 'utf8' });

/** Every file under `dir` but .git, with its bytes. */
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

/** A git repo: index.json and api.json beside guides/ (a, b, sub/c and an image). */
function repo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rename-folder-')));
  const at = (name) => path.join(dir, name);
  const put = (name, doc) => (fs.mkdirSync(path.dirname(at(name)), { recursive: true }), fs.writeFileSync(at(name), JSON.stringify(doc)));
  put('index.json', { title: 'Index', blocks: [link('./guides/a.json#top'), link('guides/b.json')] });
  put('api.json', { title: 'API', blocks: [link('./index.json')] });
  put('guides/a.json', { title: 'A', blocks: [{ type: 'heading', id: 'top', level: 1, content: [{ type: 'text', value: 'A' }] }, link('./b.json'), link('../api.json'), { type: 'image', src: './img/map.png', alt: 'Map' }] });
  put('guides/b.json', { title: 'B', blocks: [link('./a.json#top'), link('./sub/c.json')] });
  put('guides/sub/c.json', { title: 'C', blocks: [link('../a.json'), link('../../index.json')] });
  fs.mkdirSync(at('guides/img'));
  fs.writeFileSync(at('guides/img/map.png'), 'png');
  git(dir, ['init', '-q']);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'docs']);
  return { dir, at };
}

test('rename moves a folder of docs and its image, rewriting links in, out and within, with git mv', async (t) => {
  const { dir, at } = repo();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const r = await call(['rename', at('guides'), at('handbook/guides'), '--root', dir, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const name = (f) => path.relative('.', at(f));
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.files, ['guides/a.json', 'guides/b.json', 'guides/img/map.png', 'guides/sub/c.json'].map((f) => ({ from: name(f), to: name(`handbook/${f}`) })));
  const byPlace = (a, b) => `${a.file} ${a.path}`.localeCompare(`${b.file} ${b.path}`);
  assert.deepEqual(out.changed.sort(byPlace), [
    { file: name('index.json'), path: '/blocks/0', from: './guides/a.json#top', to: './handbook/guides/a.json#top' },
    { file: name('index.json'), path: '/blocks/1', from: 'guides/b.json', to: 'handbook/guides/b.json' },
    { file: name('handbook/guides/a.json'), path: '/blocks/2', from: '../api.json', to: '../../api.json' },
    { file: name('handbook/guides/sub/c.json'), path: '/blocks/1', from: '../../index.json', to: '../../../index.json' },
  ].sort(byPlace));
  // Each file keeps its relative place; the old folder is gone.
  assert.equal(fs.existsSync(at('guides')), false);
  assert.equal(fs.readFileSync(at('handbook/guides/img/map.png'), 'utf8'), 'png');
  // Links between moved docs still work unchanged.
  assert.deepEqual(hrefs(at('handbook/guides/a.json')), ['./b.json', '../../api.json', './img/map.png']);
  assert.deepEqual(hrefs(at('handbook/guides/b.json')), ['./a.json#top', './sub/c.json']);
  assert.deepEqual(hrefs(at('handbook/guides/sub/c.json')), ['../a.json', '../../../index.json']);
  // git tracks the files at their new paths: they moved with git mv.
  assert.equal(git(dir, ['ls-files', 'handbook']).stdout.trim().split('\n').length, 4);
  assert.equal(git(dir, ['ls-files', 'guides']).stdout, '');
  const check = await call(['links', '--check', dir, '--root', dir, '--json']);
  assert.equal(check.status, 0, check.stdout + check.stderr);
  assert.deepEqual(JSON.parse(check.stdout).missing, []);
});

test('rename --dry-run lists each move and link of a folder and writes nothing', async (t) => {
  const { dir, at } = repo();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const before = snapshot(dir);
  const r = await call(['rename', at('guides'), at('handbook/guides'), '--root', dir, '--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /guides -> .*handbook\/guides \(dry run\)\n/);
  assert.match(r.stdout, /\n {2}\S*guides\/img\/map\.png -> \S*handbook\/guides\/img\/map\.png\n/);
  assert.match(r.stdout, /index\.json: \/blocks\/0: \.\/guides\/a\.json#top -> \.\/handbook\/guides\/a\.json#top\n/);
  assert.deepEqual(snapshot(dir), before);
});

test('rename refuses to move a folder into itself, and onto files already there unless --force', async (t) => {
  const { dir, at } = repo();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const before = snapshot(dir);
  const inside = await call(['rename', at('guides'), at('guides/old'), '--root', dir]);
  assert.equal(inside.status, 2);
  assert.match(inside.stderr, /a folder cannot move into itself/);
  fs.mkdirSync(at('handbook/guides'), { recursive: true });
  fs.writeFileSync(at('handbook/guides/b.json'), JSON.stringify({ title: 'Old B', blocks: [] }));
  const onto = await call(['rename', at('guides'), at('handbook/guides'), '--root', dir]);
  assert.equal(onto.status, 2);
  assert.match(onto.stderr, /handbook\/guides\/b\.json is there already; rename does not overwrite it without --force/);
  assert.deepEqual(snapshot(dir), { ...before, 'handbook/guides/b.json': JSON.stringify({ title: 'Old B', blocks: [] }) });
  const forced = await call(['rename', at('guides'), at('handbook/guides'), '--root', dir, '--force']);
  assert.equal(forced.status, 0, forced.stderr);
  assert.equal(JSON.parse(fs.readFileSync(at('handbook/guides/b.json'), 'utf8')).title, 'B');
});

test('rename leaves a file where it is when the folder reaches it through a symlink that points outside', async (t) => {
  if (process.platform === 'win32') return t.skip('symlinks need rights on Windows');
  const { dir, at } = repo();
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rename-outside-')));
  t.after(() => [dir, outside].forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
  fs.mkdirSync(path.join(outside, 'some'));
  fs.writeFileSync(path.join(outside, 'some/file.png'), 'outside');
  fs.writeFileSync(path.join(outside, 'some/doc.json'), JSON.stringify({ title: 'Out', blocks: [] }));
  fs.symlinkSync(outside, at('guides/home'), 'dir');
  fs.writeFileSync(at('guides/d.json'), JSON.stringify({ title: 'D', blocks: [link('./home/some/file.png'), link('./home/some/doc.json')] }));
  const r = await call(['rename', at('guides'), at('handbook/guides'), '--root', dir, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const moved = JSON.parse(r.stdout).files.map((f) => f.from);
  assert.ok(moved.includes(path.relative('.', at('guides/d.json'))), moved.join('\n'));
  assert.ok(!moved.some((f) => f.includes('home')), moved.join('\n'));
  assert.equal(fs.readFileSync(path.join(outside, 'some/file.png'), 'utf8'), 'outside');
  assert.equal(fs.existsSync(path.join(outside, 'some/doc.json')), true);
  assert.equal(fs.existsSync(at('handbook/guides/home')), false);
});

test('rename refuses a move whose new place is reached through a symlink out of the new folder', async (t) => {
  if (process.platform === 'win32') return t.skip('symlinks need rights on Windows');
  const { dir, at } = repo();
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rename-outside-')));
  t.after(() => [dir, outside].forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
  fs.mkdirSync(at('handbook/guides'), { recursive: true });
  fs.symlinkSync(outside, at('handbook/guides/sub'), 'dir');
  const r = await call(['rename', at('guides'), at('handbook/guides'), '--root', dir, '--force']);
  assert.equal(r.status, 2, r.stderr);
  assert.deepEqual(fs.readdirSync(outside), [], 'nothing moved out of the tree');
});
