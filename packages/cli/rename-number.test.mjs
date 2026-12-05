// SPDX-License-Identifier: Apache-2.0
// rename <folder> --number: 01-, 02- prefixes follow the reading order, links follow the files, and no move clashes.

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

const link = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'See', marks: [{ type: 'link', href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });
const doc = (title, order, ...blocks) => ({ title, ...(order === undefined ? {} : { meta: { order } }), blocks: [{ type: 'paragraph', id: 'a', content: [] }, ...blocks] });
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function tree(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rename-number-'));
  for (const [name, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  }
  return dir;
}

/** Every file under `dir`, relative, sorted. */
const list = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort();

/** Each relative address in each doc under `dir` that names no file. */
function dead(dir) {
  const out = [];
  for (const f of list(dir)) {
    const walk = (v) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') {
        if (typeof v.href === 'string' && v.href.startsWith('.') && !fs.existsSync(path.resolve(path.dirname(path.join(dir, f)), v.href.replace(/#.*$/, '')))) out.push(`${f}: ${v.href}`);
        Object.values(v).forEach(walk);
      }
    };
    walk(read(path.join(dir, f)));
  }
  return out;
}

const guide = () => tree({
  'docs/01-intro.json': doc('Intro', 1, link('./02-setup.json#a')),
  'docs/02-setup.json': doc('Setup', 3, link('./01-intro.json')),
  'docs/new-guide.json': doc('New guide', 2, link('./02-setup.json')),
  'docs/index.json': doc('Contents', undefined, link('./01-intro.json'), link('./new-guide.json'), link('./02-setup.json'), link('./05-more/page.json')),
  'docs/05-more/page.json': doc('More', undefined, link('../02-setup.json#a')),
  'notes.json': doc('Notes', undefined, link('./docs/02-setup.json'), wiki('02-setup'), wiki('Setup')),
});

test('rename --number renumbers to the reading order and rewrites every link, leaving none dead', async () => {
  const dir = guide();
  try {
    const at = (f) => path.join(dir, f);
    const r = await call(['rename', at('docs'), '--number', '--root', dir, '--json']);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.deepEqual(out.files.map((f) => [path.relative(dir, path.resolve(f.from)), path.relative(dir, path.resolve(f.to))]).sort(), [
      ['docs/02-setup.json', 'docs/03-setup.json'],
      ['docs/05-more', 'docs/04-more'],
      ['docs/new-guide.json', 'docs/02-new-guide.json'],
    ]);
    assert.deepEqual(list(dir), ['docs/01-intro.json', 'docs/02-new-guide.json', 'docs/03-setup.json', 'docs/04-more/page.json', 'docs/index.json', 'notes.json'].map((f) => f.split('/').join(path.sep)));
    assert.deepEqual(dead(dir), []);
    assert.equal(read(at('docs/01-intro.json')).blocks[1].content[0].marks[0].href, './03-setup.json#a');
    assert.equal(read(at('docs/04-more/page.json')).blocks[1].content[0].marks[0].href, '../03-setup.json#a');
    assert.deepEqual(read(at('docs/index.json')).blocks.slice(1).map((b) => b.content[0].marks[0].href), ['./01-intro.json', './02-new-guide.json', './03-setup.json', './04-more/page.json']);
    const notes = read(at('notes.json'));
    assert.equal(notes.blocks[1].content[0].marks[0].href, './docs/03-setup.json');
    // A wikilink by file name follows the file; one by title is left.
    assert.equal(notes.blocks[2].content[0].target, '03-setup');
    assert.equal(notes.blocks[3].content[0].target, 'Setup');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rename --number --width 3 gives 001- prefixes', async () => {
  const dir = guide();
  try {
    const r = await call(['rename', path.join(dir, 'docs'), '--number', '--width', '3', '--root', dir]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /: 4 renamed\n/);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'docs')).sort(), ['001-intro.json', '002-new-guide.json', '003-setup.json', '004-more', 'index.json']);
    assert.deepEqual(dead(dir), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rename --number --dry-run lists the renames and writes nothing', async () => {
  const dir = guide();
  try {
    const before = list(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]);
    const r = await call(['rename', path.join(dir, 'docs'), '--number', '--dry-run', '--root', dir]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /: 3 renamed \(dry run\)\n/);
    assert.match(r.stdout, /new-guide\.json -> .*02-new-guide\.json/);
    assert.deepEqual(list(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]), before);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rename --number orders its moves so none lands on a file yet to move, a chain or a swap', async () => {
  const dir = tree({
    'a/intro.json': doc('Intro', 1),
    'a/01-intro.json': doc('Intro again', 2, link('./intro.json')),
    'b/01-x.json': doc('Second', 2),
    'b/02-x.json': doc('First', 1, link('./01-x.json')),
  });
  try {
    for (const f of ['a', 'b']) assert.equal((await call(['rename', path.join(dir, f), '--number', '--root', dir])).status, 0, f);
    assert.equal(read(path.join(dir, 'a/01-intro.json')).title, 'Intro');
    assert.equal(read(path.join(dir, 'a/02-intro.json')).title, 'Intro again');
    assert.equal(read(path.join(dir, 'a/02-intro.json')).blocks[1].content[0].marks[0].href, './01-intro.json');
    assert.equal(read(path.join(dir, 'b/01-x.json')).title, 'First');
    assert.equal(read(path.join(dir, 'b/02-x.json')).title, 'Second');
    assert.equal(read(path.join(dir, 'b/01-x.json')).blocks[1].content[0].marks[0].href, './02-x.json');
    assert.deepEqual(list(dir), ['a/01-intro.json', 'a/02-intro.json', 'b/01-x.json', 'b/02-x.json'].map((f) => f.split('/').join(path.sep)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rename --number refuses a file it would overwrite, and --width without --number', async () => {
  const dir = tree({ 'd/b.json': doc('B', 1) });
  try {
    fs.writeFileSync(path.join(dir, 'd/01-b.json'), 'not a doc');
    const r = await call(['rename', path.join(dir, 'd'), '--number', '--root', dir]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /01-b\.json is there already/);
    assert.ok(fs.existsSync(path.join(dir, 'd/b.json')));
    const w = await call(['rename', path.join(dir, 'd'), '--width', '3']);
    assert.equal(w.status, 2);
    assert.match(w.stderr, /--width is for --number/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
