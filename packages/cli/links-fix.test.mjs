import assert from 'node:assert/strict';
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

const heading = (value) => ({ type: 'heading', level: 1, content: [{ type: 'text', value }] });
const linked = (href, value) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });

// setup.json was renamed install.json (its title Setup kept), and #instal is a typo for the guide's own #install.
// tides.json links ./map.png, and mat.png and mop.png are both one edit from it, so it is left.
function folder({ tie = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-fix-'));
  const put = (name, value) => fs.writeFileSync(path.join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
  put('install.json', { title: 'Setup', blocks: [heading('Install'), { type: 'paragraph', content: [{ type: 'text', value: 'Run the installer.' }] }] });
  put('guide.json', { blocks: [heading('Install'), linked('./setup.json#install', 'the setup page'), linked('#instal', 'the install part')] });
  if (tie) {
    put('tides.json', { blocks: [{ type: 'image', src: './map.png', alt: 'Harbour map' }] });
    put('mat.png', 'png');
    put('mop.png', 'png');
  }
  return { dir, guide: path.join(dir, 'guide.json'), tides: path.join(dir, 'tides.json') };
}

const hrefs = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).blocks.slice(1).map((b) => b.content[0].marks[0].href);

test('links --check --fix rewrites a renamed doc and a mistyped #anchor, lists the tie, and exits 1 while one is left', async () => {
  const { dir, guide, tides } = folder();
  const r = await call(['links', '--check', '--fix', dir]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(r.stderr, '');
  const lines = r.stdout.trimEnd().split('\n');
  assert.deepEqual(lines.filter((l) => l.includes(': fixed ')), [`${guide}: fixed ./setup.json#install -> ./install.json#install at /blocks/1`, `${guide}: fixed #instal -> #install at /blocks/2`]);
  assert.equal(lines.filter((l) => l.startsWith(`${tides}: missing ./map.png at /blocks/0`)).length, 1);
  assert.equal(lines.at(-1), '2 fixed, 1 left missing');
  assert.deepEqual(hrefs(guide), ['./install.json#install', '#install']);
  assert.equal(JSON.parse(fs.readFileSync(tides, 'utf8')).blocks[0].src, './map.png');

  const again = await call(['links', '--check', '--fix', guide]);
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.equal(again.stdout, '0 fixed, 0 left missing\n');
  fs.rmSync(dir, { recursive: true });
});

test('links --check --fix --dry-run lists what it would fix and changes no file', async () => {
  const { dir, guide, tides } = folder();
  const before = [fs.readFileSync(guide, 'utf8'), fs.readFileSync(tides, 'utf8')];
  const r = await call(['links', '--check', '--fix', '--dry-run', dir]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(r.stdout.includes(`${guide}: would fix ./setup.json#install -> ./install.json#install at /blocks/1\n`), r.stdout);
  assert.ok(r.stdout.includes(`${guide}: would fix #instal -> #install at /blocks/2\n`), r.stdout);
  assert.ok(r.stdout.endsWith('2 to fix, 1 left missing\n'), r.stdout);
  assert.deepEqual([fs.readFileSync(guide, 'utf8'), fs.readFileSync(tides, 'utf8')], before);
  fs.rmSync(dir, { recursive: true });
});

test('links --check --fix --json lists fixed and left', async () => {
  const { dir, guide, tides } = folder();
  const r = await call(['links', '--check', '--fix', '--json', dir]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(Object.keys(out), ['fixed', 'left']);
  assert.deepEqual(out.fixed, [
    { file: guide, path: '/blocks/1', from: './setup.json#install', to: './install.json#install' },
    { file: guide, path: '/blocks/2', from: '#instal', to: '#install' },
  ]);
  assert.equal(out.left.length, 1);
  assert.deepEqual({ ...out.left[0], near: typeof out.left[0].near }, { file: tides, href: './map.png', path: '/blocks/0', near: 'string' });
  fs.rmSync(dir, { recursive: true });
});

test('check --fix fixes the dead links too, so links has no problem left', async () => {
  const { dir, guide } = folder({ tie: false });
  const r = await call(['check', dir, '--fix']);
  const lines = r.stdout.trimEnd().split('\n');
  assert.ok(lines.includes(`${guide}: fixed ./setup.json#install -> ./install.json#install at /blocks/1`), r.stdout + r.stderr);
  assert.ok(lines.includes(`${guide}: fixed #instal -> #install at /blocks/2`), r.stdout);
  assert.equal(lines.at(-1), 'links: 0 problems');
  assert.deepEqual(hrefs(guide), ['./install.json#install', '#install']);
  fs.rmSync(dir, { recursive: true });
});

test('links --fix needs --check, files and no --external', async () => {
  for (const args of [['--fix', 'a.json'], ['--check', '--dry-run', 'a.json'], ['--check', '--fix', '--external', 'a.json'], ['--check', '--fix', '-']]) {
    const r = await call(['links', ...args]);
    assert.equal(r.status, 2, args.join(' '));
  }
});
