// SPDX-License-Identifier: Apache-2.0
// import <folder> -o <folder> --watch: after the first import, each saved note is imported again to its
// doc (a byte-identical one left untouched), a renamed note moves its doc and the links to it, a deleted
// one leaves its doc orphaned or, with --prune, removes it; Ctrl-C exits 0.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runFolder } from './commands/import.js';
import { main } from './index.js';
import { addresses } from './link-list.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const OLD = 1_000_000; // seconds: an mtime no write of today's can have

/** A temp notes/ folder holding `files`, imported to docs/ with --watch over a fake watcher and a fake clock. */
async function harness(files, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-watch-'));
  const notes = path.join(dir, 'notes');
  const docs = path.join(dir, 'docs');
  fs.mkdirSync(notes);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(notes, name), text);
  const out = [];
  const err = [];
  const timers = new Map();
  let next = 1;
  let listener;
  let watching;
  const ready = new Promise((resolve) => (watching = resolve));
  const watch = (folder, options, fn) => {
    assert.equal(folder, notes);
    assert.deepEqual(options, { recursive: true });
    listener = fn;
    watching();
    return { close() {}, on() {} };
  };
  const clock = { setTimeout: (fn) => (timers.set(next, fn), next++), clearTimeout: (id) => void timers.delete(id) };
  let stop;
  const stopped = new Promise((resolve) => (stop = resolve));
  const io = { stdout: (t) => void out.push(t), stderr: (t) => void err.push(t) };
  const done = runFolder(notes, docs, { watch: true, ...opts }, io, { watch, clock, stopped });
  await ready;
  out.length = 0;
  const doc = (name) => path.join(docs, name);
  return {
    out,
    err,
    note: (name) => path.join(notes, name),
    doc,
    read: (name) => JSON.parse(fs.readFileSync(doc(name), 'utf8')),
    /** Set a doc's mtime far back, so a later write shows. */
    age: (name) => fs.utimesSync(doc(name), OLD, OLD),
    untouched: (name) => fs.statSync(doc(name)).mtimeMs === OLD * 1000,
    event: (name, kind = 'change') => listener(kind, name),
    /** Let the 150 ms pass: run each waiting timer and its batch. */
    async tick() {
      const due = [...timers.values()];
      timers.clear();
      await Promise.all(due.map((fn) => fn()));
    },
    async end() {
      stop();
      const code = await done;
      fs.rmSync(dir, { recursive: true });
      return code;
    },
  };
}

const linkTo = (doc) => addresses(doc.blocks).map((a) => a.href).join(' ');

test('an edited note rewrites only its doc; a save with no change writes nothing; a rename moves its doc and the link to it; --prune removes a deleted one', async () => {
  const h = await harness({ 'a.md': '# A\n\nSee [b](./b.md).\n', 'b.md': '# B\n\nFirst.\n' }, { prune: true });
  assert.equal(linkTo(h.read('a.json')), './b.json');
  h.age('a.json');
  h.age('b.json');

  fs.writeFileSync(h.note('b.md'), '# B\n\nSecond.\n');
  h.event('b.md');
  h.event('b.md'); // a burst counts once
  await h.tick();
  assert.deepEqual(h.out, [`${h.note('b.md')} -> ${h.doc('b.json')}: 0 notices, written\n`]);
  assert.match(JSON.stringify(h.read('b.json')), /Second\./);
  assert.ok(h.untouched('a.json'), 'a.json was not written');

  h.out.length = 0;
  h.age('b.json');
  fs.writeFileSync(h.note('b.md'), '# B\n\nSecond.\n');
  h.event('b.md');
  await h.tick();
  assert.deepEqual(h.out, [`${h.note('b.md')} -> ${h.doc('b.json')}: 0 notices, unchanged\n`]);
  assert.ok(h.untouched('b.json'), 'an unchanged doc is not written');

  h.out.length = 0;
  fs.renameSync(h.note('b.md'), h.note('c.md'));
  h.event('b.md', 'rename');
  h.event('c.md', 'rename');
  await h.tick();
  assert.deepEqual(h.out, [`${h.note('b.md')} renamed ${h.note('c.md')}: ${h.doc('b.json')} moved to ${h.doc('c.json')}, 1 link rewritten\n`]);
  assert.equal(fs.existsSync(h.doc('b.json')), false);
  assert.match(JSON.stringify(h.read('c.json')), /Second\./);
  assert.equal(linkTo(h.read('a.json')), './c.json');

  h.out.length = 0;
  fs.rmSync(h.note('c.md'));
  h.event('c.md', 'rename');
  await h.tick();
  assert.deepEqual(h.out, [`${h.note('c.md')}: deleted, ${h.doc('c.json')} removed\n`]);
  assert.equal(fs.existsSync(h.doc('c.json')), false);
  assert.deepEqual(h.err.filter((t) => !t.startsWith('Watching ') && !t.includes('link_to_doc')), []);
  assert.equal(await h.end(), 0);
});

test('without --prune a deleted note leaves its doc, named orphaned; editor temp files and other files are left out', async () => {
  const h = await harness({ 'a.md': '# A\n' });
  fs.writeFileSync(h.note('.#a.md'), 'lock');
  h.event('.#a.md');
  h.event('notes.txt');
  await h.tick();
  assert.deepEqual(h.out, []);
  fs.rmSync(h.note('a.md'));
  h.event('a.md', 'rename');
  await h.tick();
  assert.deepEqual(h.out, [`${h.note('a.md')}: deleted; ${h.doc('a.json')} is now orphaned (--prune removes it)\n`]);
  assert.ok(fs.existsSync(h.doc('a.json')));
  assert.equal(await h.end(), 0);
});

test('a note added while watching is imported to its doc', async () => {
  const h = await harness({ 'a.md': '# A\n' });
  fs.writeFileSync(h.note('new.md'), '# New\n');
  h.event('new.md', 'rename');
  await h.tick();
  assert.deepEqual(h.out, [`${h.note('new.md')} -> ${h.doc('new.json')}: 0 notices, written\n`]);
  assert.equal(h.read('new.json').blocks[0].type, 'heading');
  assert.equal(await h.end(), 0);
});

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('--watch with stdout, a single file, --check or --json, and --prune alone, are usage errors', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-watch-usage-'));
  const note = path.join(dir, 'a.md');
  fs.writeFileSync(note, '# A\n');
  const out = path.join(os.tmpdir(), `import-watch-usage-out-${path.basename(dir)}`);
  for (const args of [[dir, '--watch'], [dir, '-o', '-', '--watch'], [note, '-o', out, '--watch'], [dir, '-o', out, '--watch', '--check'], [dir, '-o', out, '--watch', '--json'], [dir, '-o', out, '--prune']]) {
    const r = await call(['import', ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(fs.existsSync(out), false, 'nothing written');
  }
  fs.rmSync(dir, { recursive: true });
});

test('Ctrl-C (SIGINT) stops import --watch with exit 0', { timeout: 30_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-watch-sigint-'));
  fs.mkdirSync(path.join(dir, 'notes'));
  fs.writeFileSync(path.join(dir, 'notes', 'a.md'), '# A\n');
  const child = spawn(process.execPath, [BIN, 'import', 'notes', '-o', 'docs', '--watch'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  const exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
  let said = '';
  await new Promise((resolve, reject) => {
    child.stderr.on('data', (d) => {
      said += d;
      if (said.includes('Watching ')) resolve();
    });
    exited.then(() => reject(new Error(`exited before watching: ${said}`)));
  });
  assert.ok(fs.existsSync(path.join(dir, 'docs', 'a.json')));
  child.kill('SIGINT');
  assert.deepEqual(await exited, { code: 0, signal: null });
  fs.rmSync(dir, { recursive: true });
});
