import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { watchFolder } from './commands/watch.js';
import { tidied } from './watch-fix.js';

const text = (value) => [{ type: 'text', value }];
const heading = (id, level, value) => ({ type: 'heading', id, level, content: text(value) });
// An h2 then an h4 (a heading jump), a stale toc, laid out on one line.
const messy = {
  title: 'Tides',
  blocks: [heading('tides', 2, 'Tides'), { type: 'toc', items: [] }, { type: 'paragraph', content: text('The tide turns at noon.') }, heading('noon', 4, 'Noon')],
};

/** watch --fix over a temp folder holding `docs`, with a fake watcher and a fake clock. */
async function harness(docs, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-fix-'));
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  const out = [];
  const timers = new Map();
  let next = 1;
  let listener;
  let watching;
  const ready = new Promise((resolve) => (watching = resolve));
  const watch = (_folder, _options, fn) => {
    listener = fn;
    watching();
    return { close() {}, on() {} };
  };
  const clock = { setTimeout: (fn) => (timers.set(next, fn), next++), clearTimeout: (id) => void timers.delete(id) };
  let stop;
  const stopped = new Promise((resolve) => (stop = resolve));
  const io = { stdout: (t) => void out.push(t), stderr: (t) => void out.push(`stderr: ${t}`) };
  const done = watchFolder(dir, { noConfig: true, fix: true, ...opts }, io, { watch, clock, stopped });
  await ready;
  return {
    dir,
    out,
    /** The change event an editor's save (or watch's own write) sends. */
    event: (name) => listener('change', name),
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

test('watch --fix rewrites a saved doc once: h4 to h3, a fresh toc, laid out, with one fixed line', async () => {
  const w = await harness({ 'notes.json': { blocks: [heading('a', 1, 'Notes')] } });
  w.out.length = 0;
  const file = path.join(w.dir, 'tides.json');
  fs.writeFileSync(file, JSON.stringify(messy));
  w.event('tides.json');
  await w.tick();

  const written = fs.readFileSync(file, 'utf8');
  const doc = JSON.parse(written);
  assert.equal(written, `${JSON.stringify(doc, null, 2)}\n`, 'laid out as format lays it out');
  assert.equal(doc.blocks[3].level, 3, 'the h4 after an h2 is an h3');
  assert.deepEqual(doc.blocks[1].items, [
    { text: 'Tides', level: 2, anchor: 'tides' },
    { text: 'Noon', level: 3, anchor: 'noon' },
  ]);
  assert.deepEqual(w.out, [`${file}: fixed 3 (upgrade 0, lint 1, toc 1, format 1)\n`]);
  w.out.length = 0;

  // The change event of watch's own write: nothing written, nothing printed, so no loop.
  const mtime = fs.statSync(file).mtimeMs;
  w.event('tides.json');
  await w.tick();
  assert.equal(fs.statSync(file).mtimeMs, mtime);
  // A save of the same bytes again: nothing to fix, nothing printed.
  fs.writeFileSync(file, written);
  w.event('tides.json');
  await w.tick();
  assert.deepEqual(w.out, []);
  assert.equal(fs.readFileSync(file, 'utf8'), written);
  assert.equal(await w.end(), 0);
});

test('watch --fix leaves a tidy doc, a broken one and, with --skip lint, the heading jump alone', async () => {
  const w = await harness({}, { skip: 'lint' });
  const tidy = path.join(w.dir, 'tidy.json');
  fs.writeFileSync(tidy, `${JSON.stringify({ blocks: [heading('a', 1, 'A')] }, null, 2)}\n`);
  fs.writeFileSync(path.join(w.dir, 'broken.json'), '{"blocks": [');
  fs.writeFileSync(path.join(w.dir, 'jump.json'), JSON.stringify({ blocks: [heading('a', 2, 'A'), heading('b', 4, 'B')] }));
  w.out.length = 0;
  for (const name of ['tidy.json', 'broken.json', 'jump.json']) w.event(name);
  await w.tick();
  assert.equal(fs.readFileSync(path.join(w.dir, 'broken.json'), 'utf8'), '{"blocks": [');
  assert.equal(JSON.parse(fs.readFileSync(path.join(w.dir, 'jump.json'), 'utf8')).blocks[1].level, 4);
  assert.ok(!w.out.some((l) => l.includes('tidy.json')), 'a tidy doc is not rewritten');
  assert.ok(w.out.includes(`${path.join(w.dir, 'jump.json')}: fixed 1 (upgrade 0, lint 0, toc 0, format 1)\n`));
  assert.equal(await w.end(), 0);
});

test('tidied leaves a doc with a repeated key, and a tidy doc, as they are', () => {
  assert.equal(tidied('a.json', '{"blocks": [], "blocks": []}'), null);
  assert.equal(tidied('a.json', `${JSON.stringify({ blocks: [heading('a', 1, 'A')] }, null, 2)}\n`), null);
});
