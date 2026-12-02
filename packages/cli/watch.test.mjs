import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { watchFolder } from './commands/watch.js';
import { main } from './index.js';

const words = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const clean = { blocks: [words('Boats leave at noon.')] };
const noAlt = { blocks: [{ type: 'image', src: 'https://example.com/harbour.png' }] };

/** watch over a temp folder holding `docs`, with a fake watcher and a fake clock: no timers, no real file events. */
async function harness(docs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-command-'));
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  const out = [];
  const timers = new Map();
  let next = 1;
  let listener;
  let closed = false;
  let watching;
  const ready = new Promise((resolve) => (watching = resolve));
  const watch = (folder, options, fn) => {
    assert.equal(folder, dir);
    assert.deepEqual(options, { recursive: true });
    listener = fn;
    watching();
    return { close: () => void (closed = true), on() {} };
  };
  const clock = { setTimeout: (fn) => (timers.set(next, fn), next++), clearTimeout: (id) => void timers.delete(id) };
  let stop;
  const stopped = new Promise((resolve) => (stop = resolve));
  const io = { stdout: (t) => void out.push(t), stderr() {} };
  const done = watchFolder(dir, { noConfig: true }, io, { watch, clock, stopped });
  await ready;
  return {
    dir,
    out,
    /** Write a doc and send its change event, as an editor's save does. */
    save(name, doc) {
      fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
      listener('change', name);
    },
    event: (name) => listener('rename', name),
    pending: () => timers.size,
    /** Let the 150 ms pass: run each waiting timer and its recheck. */
    async tick() {
      const due = [...timers.values()];
      timers.clear();
      await Promise.all(due.map((fn) => fn()));
    },
    async end() {
      stop();
      const code = await done;
      fs.rmSync(dir, { recursive: true });
      return { code, closed };
    },
  };
}

test('watch checks the folder once, then prints a broken save, nothing for an unchanged save, and clean now for the fix', async () => {
  const w = await harness({ 'guide.json': clean, 'notes.json': clean });
  assert.deepEqual(w.out, ['total: 0 problems in 0 of 2 docs\n']);
  w.out.length = 0;
  const guide = path.join(w.dir, 'guide.json');

  // Two saves within the debounce count once.
  w.save('guide.json', noAlt);
  w.save('guide.json', noAlt);
  assert.equal(w.pending(), 1);
  await w.tick();
  assert.deepEqual(w.out, [`${guide}: lint image-alt at /blocks/0: the image has no alt text; say what it shows in alt\ntotal: 1 problem in 1 of 2 docs\n`]);
  w.out.length = 0;

  w.save('guide.json', noAlt);
  await w.tick();
  assert.deepEqual(w.out, [], 'an unchanged save prints nothing');

  w.save('guide.json', clean);
  await w.tick();
  assert.deepEqual(w.out, [`${guide}: clean now\ntotal: 0 problems in 0 of 2 docs\n`]);

  const { code, closed } = await w.end();
  assert.equal(code, 0);
  assert.ok(closed, 'the watcher is closed on stop');
});

test('watch prints the problems found at start, and a new clean doc prints nothing', async () => {
  const w = await harness({ 'a.json': noAlt });
  assert.deepEqual(w.out, [`${path.join(w.dir, 'a.json')}: lint image-alt at /blocks/0: the image has no alt text; say what it shows in alt\ntotal: 1 problem in 1 of 1 doc\n`]);
  w.out.length = 0;
  w.save('b.json', clean);
  await w.tick();
  assert.deepEqual(w.out, []);
  assert.equal((await w.end()).code, 0);
});

test('watch leaves editor temp files, dot folders, non-docs and the config out', async () => {
  const w = await harness({ 'a.json': clean });
  for (const name of ['.#a.json', '#a.json#', 'a.json~', 'a.json.swp', '4913', path.join('.git', 'x.json'), path.join('node_modules', 'x.json'), 'portable-doc.json', 'notes.md']) w.event(name);
  w.event(null);
  assert.equal(w.pending(), 0);
  w.event(path.join('sub', 'b.json'));
  assert.equal(w.pending(), 1);
  assert.equal((await w.end()).code, 0);
});

test('watch takes one folder and not stdin', async () => {
  const io = { stdout() {}, stderr() {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['watch', '-'], io), 2);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'watch-file-')), 'a.json');
  fs.writeFileSync(file, JSON.stringify(clean));
  assert.equal(await main(['watch', file], io), 2);
  fs.rmSync(path.dirname(file), { recursive: true });
});
