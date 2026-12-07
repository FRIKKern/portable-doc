// SPDX-License-Identifier: Apache-2.0
// convert <input> <output> --watch: after the first conversion, each saved input is converted again and its
// output written only when the bytes differ; the output is never watched; a deleted input's output stays,
// or goes with --prune; Ctrl-C exits 0.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { run } from './commands/convert.js';
import { main } from './index.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const OLD = 1_000_000; // seconds: an mtime no write of today's can have
const NOTE = (word) => `* Tides\n\nThe tide turns at ${word}.\n`;

/** A temp folder holding `files`, converted from `input` to `output` (both relative to it) with --watch over a fake watcher and clock. */
async function harness(files, input, output, args = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'convert-watch-'));
  const at = (rel) => path.join(dir, rel);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(at(name)), { recursive: true });
    fs.writeFileSync(at(name), text);
  }
  const out = [];
  const err = [];
  const timers = new Map();
  let next = 1;
  let listener;
  let watching;
  const ready = new Promise((resolve) => (watching = resolve));
  const watched = [];
  const watch = (root, options, fn) => {
    watched.push([root, options]);
    listener = fn;
    watching();
    return { close() {}, on() {} };
  };
  const clock = { setTimeout: (fn) => (timers.set(next, fn), next++), clearTimeout: (id) => void timers.delete(id) };
  let stop;
  const stopped = new Promise((resolve) => (stop = resolve));
  const io = { stdout: (t) => void out.push(t), stderr: (t) => void err.push(t), readStdin: async () => '', stdinIsTTY: false };
  const first = [];
  const done = run([at(input), at(output), '--watch', ...args], { ...io, stdout: (t) => void (listener ? out : first).push(t) }, { watch, clock, stopped });
  await Promise.race([ready, done]);
  return {
    at,
    out,
    err,
    first,
    watched,
    timers,
    /** Set a file's mtime far back, so a later write shows. */
    age: (rel) => fs.utimesSync(at(rel), OLD, OLD),
    untouched: (rel) => fs.statSync(at(rel)).mtimeMs === OLD * 1000,
    event: (name, kind = 'change') => listener(kind, name),
    /** Let the 150 ms pass: run each waiting timer and its conversion. */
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

test('convert notes/ out/ --to latex --watch converts all, then a saved note rewrites only its .tex, and an unchanged save writes nothing', async () => {
  const h = await harness({ 'notes/a.org': NOTE('noon'), 'notes/b.org': NOTE('dusk') }, 'notes', 'out', ['--to', 'latex']);
  assert.deepEqual(h.watched, [[h.at('notes'), { recursive: true }]]);
  assert.match(h.first.join(''), /a\.org -> .*a\.tex\n.*b\.org -> .*b\.tex\n/s);
  assert.match(fs.readFileSync(h.at('out/a.tex'), 'utf8'), /noon/);
  h.age('out/a.tex');
  h.age('out/b.tex');

  fs.writeFileSync(h.at('notes/a.org'), NOTE('midnight'));
  h.event('a.org');
  h.event('a.org', 'rename'); // an editor that saves by rename: one burst, one conversion
  assert.equal(h.timers.size, 1);
  await h.tick();
  assert.match(fs.readFileSync(h.at('out/a.tex'), 'utf8'), /midnight/);
  assert.ok(!h.untouched('out/a.tex'), 'a.tex is rewritten');
  assert.ok(h.untouched('out/b.tex'), 'b.tex is left alone');
  assert.equal(h.out.length, 1);
  assert.match(h.out[0], /a\.org -> .*a\.tex: \d+ notices?, written\n$/);

  h.age('out/a.tex');
  h.event('a.org');
  await h.tick();
  assert.ok(h.untouched('out/a.tex'), 'a save that changes nothing writes nothing');
  assert.match(h.out[1], /a\.org -> .*a\.tex: \d+ notices?, unchanged\n$/);

  // Editor temp names, dot folders and files convert does not read start nothing.
  for (const name of ['.#a.org', '~a.org', '.git/a.org', 'node_modules/x.org', 'a.org.swp']) h.event(name);
  assert.equal(h.timers.size, 0);
  assert.equal(await h.end(), 0);
});

test('a deleted note leaves its .tex, named as orphaned; with --prune its .tex is removed', async () => {
  const kept = await harness({ 'notes/a.org': NOTE('noon') }, 'notes', 'out', ['--to', 'latex']);
  fs.rmSync(kept.at('notes/a.org'));
  kept.event('a.org', 'rename');
  await kept.tick();
  assert.ok(fs.existsSync(kept.at('out/a.tex')));
  assert.match(kept.out.join(''), /a\.org: deleted; .*a\.tex is now orphaned \(--prune removes it\)\n/);
  assert.equal(await kept.end(), 0);

  const pruned = await harness({ 'notes/a.org': NOTE('noon'), 'notes/b.org': NOTE('dusk') }, 'notes', 'out', ['--to', 'latex', '--prune']);
  fs.rmSync(pruned.at('notes/a.org'));
  pruned.event('a.org', 'rename');
  await pruned.tick();
  assert.ok(!fs.existsSync(pruned.at('out/a.tex')), '--prune removes a.tex');
  assert.ok(fs.existsSync(pruned.at('out/b.tex')));
  assert.match(pruned.out.join(''), /a\.org: deleted, .*a\.tex removed\n/);
  // A note saved again after it is gone is converted again.
  fs.writeFileSync(pruned.at('notes/a.org'), NOTE('dawn'));
  pruned.event('a.org', 'rename');
  await pruned.tick();
  assert.match(fs.readFileSync(pruned.at('out/a.tex'), 'utf8'), /dawn/);
  assert.equal(await pruned.end(), 0);
});

test('an output beside the input is never converted again, and an output folder inside notes/ is refused before watching', async () => {
  const h = await harness({ 'notes/a.org': NOTE('noon') }, 'notes/a.org', 'notes/a.tex');
  assert.deepEqual(h.watched, [[h.at('notes'), { recursive: false }]]);
  h.event('a.tex');
  assert.equal(h.timers.size, 0, 'writing the output starts nothing');
  h.age('notes/a.tex');
  fs.writeFileSync(h.at('notes/a.org'), NOTE('dusk'));
  h.event('a.org');
  await h.tick();
  assert.match(fs.readFileSync(h.at('notes/a.tex'), 'utf8'), /dusk/);
  h.event('a.tex');
  assert.equal(h.timers.size, 0, 'its own write does not loop');
  assert.equal(h.out.length, 1);

  for (const [args, words] of [
    [['notes', 'notes/out', '--to', 'latex', '--watch'], /the output folder cannot be inside the input folder/],
    [['notes', 'out', '--to', 'latex', '--prune'], /--prune goes with --watch/],
    [['notes', 'out', '--to', 'latex', '--watch', '--report'], /--watch and --report do not go together/],
    [['notes/a.org', '-', '--to', 'latex', '--watch'], /needs a file, not stdout/],
  ]) {
    let err = '';
    const io = { stdout: () => {}, stderr: (t) => void (err += t), readStdin: async () => '', stdinIsTTY: false };
    assert.equal(await main(['convert', ...args.map((a) => (/^(notes|out)/.test(a) ? h.at(a) : a))], io), 2);
    assert.match(err, words);
  }
  assert.ok(!fs.existsSync(h.at('notes/out')) && !fs.existsSync(h.at('out')));
  assert.equal(await h.end(), 0);
});

test('SIGINT stops convert --watch with exit 0', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'convert-watch-'));
  fs.mkdirSync(path.join(dir, 'notes'));
  fs.writeFileSync(path.join(dir, 'notes/a.org'), NOTE('noon'));
  const child = spawn(process.execPath, [BIN, 'convert', 'notes', 'out', '--to', 'latex', '--watch'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  const exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
  await new Promise((resolve, reject) => {
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
      if (stderr.includes('Ctrl-C stops')) resolve();
    });
    child.on('exit', () => reject(new Error(`exited before watching: ${stderr}`)));
  });
  child.kill('SIGINT');
  assert.deepEqual(await exited, { code: 0, signal: null });
  assert.ok(fs.existsSync(path.join(dir, 'out/a.tex')));
  fs.rmSync(dir, { recursive: true });
});

test('convert --watch updates named dotfile configs in folder and single-file mode while ignoring hidden dirs and temp files', async () => {
  const folder = await harness(
    {
      'in/.eslintrc.json': '{ "rules": { "semi": "warn" } }\n',
      'in/.hidden.json': '{ "rules": { "no-console": "error" } }\n',
      'in/#autosave.json': '{ "rules": { "eqeqeq": "error" } }\n',
    },
    'in',
    'out',
    ['--to', 'markdown', '--from', 'eslintrc'],
  );
  assert.match(fs.readFileSync(folder.at('out/.eslintrc.md'), 'utf8'), /semi.*warn/);
  assert.equal(fs.existsSync(folder.at('out/.hidden.md')), false, '.hidden.json skipped at startup');
  assert.equal(fs.existsSync(folder.at('out/#autosave.md')), false, '#autosave.json skipped at startup');
  folder.age('out/.eslintrc.md');

  fs.writeFileSync(folder.at('in/.eslintrc.json'), '{ "rules": { "semi": "error" } }\n');
  folder.event('.eslintrc.json');
  assert.equal(folder.timers.size, 1);
  await folder.tick();
  assert.match(fs.readFileSync(folder.at('out/.eslintrc.md'), 'utf8'), /semi.*error/);
  assert.ok(!folder.untouched('out/.eslintrc.md'));

  for (const ignored of ['.git/.eslintrc.json', 'node_modules/.eslintrc.json', '.#.eslintrc.json', '.eslintrc.json.swp', '~.eslintrc.json', '.hidden.json', '#autosave.json']) folder.event(ignored);
  assert.equal(folder.timers.size, 0);
  assert.equal(await folder.end(), 0);

  const single = await harness({ 'in/.eslintrc.json': '{ "rules": { "eqeqeq": "warn" } }\n' }, 'in/.eslintrc.json', 'out.md');
  assert.match(fs.readFileSync(single.at('out.md'), 'utf8'), /eqeqeq.*warn/);
  single.age('out.md');
  fs.writeFileSync(single.at('in/.eslintrc.json'), '{ "rules": { "eqeqeq": "error" } }\n');
  single.event('.eslintrc.json');
  assert.equal(single.timers.size, 1);
  await single.tick();
  assert.match(fs.readFileSync(single.at('out.md'), 'utf8'), /eqeqeq.*error/);
  assert.ok(!single.untouched('out.md'));
  for (const ignored of ['.#.eslintrc.json', '.eslintrc.json.swp', 'other.md']) single.event(ignored);
  assert.equal(single.timers.size, 0);
  assert.equal(await single.end(), 0);
});
