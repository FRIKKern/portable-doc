// SPDX-License-Identifier: Apache-2.0
// watch --fix: each saved doc is tidied in place (lint --fix, toc --write, format --write) before the
// check, written back only when its bytes change, and the change event its own write causes is not
// tidied or checked again. Driven over a temp folder with a fake watcher and a fake clock.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { watchFolder } from './commands/watch.js';

const text = (value) => [{ type: 'text', value }];
const heading = (id, level, value) => ({ type: 'heading', id, level, content: text(value) });
const para = (value) => ({ type: 'paragraph', content: text(value) });
const clean = { blocks: [para('Boats leave at noon.')] };
// An h2 then an h4, a toc that lists a heading no longer there; saved compact, not laid out.
const messy = {
  title: 'Harbour',
  blocks: [heading('harbour', 2, 'Harbour'), { type: 'toc', items: [{ text: 'Old', level: 2, anchor: 'old' }] }, para('Boats leave at noon.'), heading('tides', 4, 'Tides'), para('The tide turns at one.')],
};

/** watch --fix over a temp folder holding `docs`, with a fake watcher and clock, counting every file write. */
async function harness(docs, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-fix-'));
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  const out = [];
  const timers = new Map();
  let next = 1;
  let listener;
  let watching;
  const ready = new Promise((resolve) => (watching = resolve));
  const watch = (_folder, _options, fn) => ((listener = fn), watching(), { close() {}, on() {} });
  const clock = { setTimeout: (fn) => (timers.set(next, fn), next++), clearTimeout: (id) => void timers.delete(id) };
  let stop;
  const stopped = new Promise((resolve) => (stop = resolve));
  const done = watchFolder(dir, { noConfig: true, fix: true, ...opts }, { stdout: (t) => void out.push(t), stderr: (t) => void out.push(`stderr: ${t}`) }, { watch, clock, stopped });
  await ready;
  out.length = 0;
  return {
    dir,
    out,
    pending: () => timers.size,
    /** An editor's save: the doc written compact, then its change event. */
    save(name, doc) {
      fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
      listener('change', name);
    },
    /** A change event with no write, as the one --fix's own write causes. */
    event: (name) => listener('change', name),
    /** Let the 150 ms pass; returns how many files watch wrote meanwhile. */
    async tick() {
      const write = fs.writeFileSync;
      let writes = 0;
      fs.writeFileSync = (file, data, options) => (writes++, write(file, data, options));
      try {
        const due = [...timers.values()];
        timers.clear();
        await Promise.all(due.map((fn) => fn()));
      } finally {
        fs.writeFileSync = write;
      }
      return writes;
    },
    async end() {
      stop();
      const code = await done;
      fs.rmSync(dir, { recursive: true });
      return code;
    },
  };
}

test('watch --fix rewrites a saved doc once with the heading fixed, a fresh toc and the layout, and its own write does not loop', async () => {
  const w = await harness({ 'guide.json': clean });
  const guide = path.join(w.dir, 'guide.json');

  w.save('guide.json', messy);
  assert.equal(await w.tick(), 1, 'the doc is written back once');
  assert.deepEqual(w.out, [`${guide}: fixed lint 1, toc, layout\n`], 'one fixed line; the fixed doc is clean, so the check prints nothing');
  const tidy = fs.readFileSync(guide, 'utf8');
  const doc = JSON.parse(tidy);
  assert.equal(tidy, `${JSON.stringify(doc, null, 2)}\n`, 'laid out as format --write lays it out');
  assert.equal(doc.blocks[3].level, 3, 'the h4 under an h2 is an h3');
  assert.deepEqual(
    doc.blocks[1].items.map((i) => [i.text, i.level]),
    [
      ['Harbour', 2],
      ['Tides', 3],
    ],
    'the toc lists the headings as they are now',
  );
  w.out.length = 0;

  // The change event --fix's own write causes: nothing tidied, nothing written, nothing printed.
  w.event('guide.json');
  assert.equal(await w.tick(), 0);
  assert.deepEqual(w.out, []);
  assert.equal(w.pending(), 0, 'no save is waiting: it does not retrigger');

  // The writer saves the tidy doc again, unchanged: nothing written, nothing printed.
  fs.writeFileSync(guide, tidy);
  w.event('guide.json');
  assert.equal(await w.tick(), 0);
  assert.deepEqual(w.out, []);
  assert.equal(w.pending(), 0);
  assert.equal(fs.readFileSync(guide, 'utf8'), tidy);

  assert.equal(await w.end(), 0);
});

test('watch --fix --skip lint leaves the heading jump and still refreshes the toc and the layout', async () => {
  const w = await harness({ 'guide.json': clean }, { skip: 'lint' });
  const guide = path.join(w.dir, 'guide.json');
  w.save('guide.json', messy);
  assert.equal(await w.tick(), 1);
  assert.deepEqual(w.out, [`${guide}: fixed toc, layout\n`]);
  const doc = JSON.parse(fs.readFileSync(guide, 'utf8'));
  assert.equal(doc.blocks[3].level, 4, 'lint is skipped, so its fix is too');
  assert.deepEqual(
    doc.blocks[1].items.map((i) => i.text),
    ['Harbour', 'Tides'],
  );
  assert.equal(await w.end(), 0);
});

test('watch --fix leaves a doc that is not JSON as it is and reports it as check does', async () => {
  const w = await harness({ 'guide.json': clean });
  const guide = path.join(w.dir, 'guide.json');
  fs.writeFileSync(guide, '{ "blocks": [');
  w.event('guide.json');
  assert.equal(await w.tick(), 0);
  assert.equal(fs.readFileSync(guide, 'utf8'), '{ "blocks": [');
  assert.equal(w.out.length, 1);
  assert.match(w.out[0], /^.*guide\.json: .*\ntotal: 1 problem in 1 of 1 doc\n$/s);
  assert.equal(await w.end(), 0);
});
