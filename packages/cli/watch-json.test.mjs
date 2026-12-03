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
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

/** watch --json over a temp folder holding `docs`, with a fake watcher and a fake clock. */
async function harness(docs, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-json-'));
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
  const io = { stdout: (t) => void out.push(t), stderr() {} };
  const done = watchFolder(dir, { noConfig: true, json: true, ...opts }, io, { watch, clock, stopped });
  await ready;
  return {
    dir,
    /** The objects printed since the last call: each write is one whole line that parses as JSON. */
    take() {
      const lines = out.splice(0);
      for (const l of lines) assert.match(l, /^\{.*\}\n$/, 'one line per write');
      return lines.map((l) => JSON.parse(l));
    },
    save(name, doc) {
      fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
      listener('change', name);
    },
    remove(name) {
      fs.rmSync(path.join(dir, name));
      listener('rename', name);
    },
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

test('watch --json prints an initial line per doc, a changed line in check --json row shape, and a removed line', async () => {
  const w = await harness({ 'guide.json': clean, 'notes.json': noAlt });
  const guide = path.join(w.dir, 'guide.json');
  const notes = path.join(w.dir, 'notes.json');

  const initial = w.take();
  for (const o of initial) assert.match(o.time, TIME);
  assert.deepEqual(
    initial.map(({ time, ...o }) => o).sort((a, b) => a.file.localeCompare(b.file)),
    [
      { event: 'initial', file: guide, problems: [] },
      { event: 'initial', file: notes, problems: [{ file: notes, check: 'lint', rule: 'image-alt', path: '/blocks/0', message: 'the image has no alt text; say what it shows in alt' }] },
    ],
  );

  // The row is the one check --json prints for the same doc.
  w.save('guide.json', noAlt);
  await w.tick();
  const checked = [];
  await main(['check', '--json', '--no-config', guide], { stdout: (t) => void checked.push(t), stderr() {} });
  const [changed, ...rest] = w.take();
  assert.equal(rest.length, 0);
  assert.equal(changed.event, 'changed');
  assert.equal(changed.file, guide);
  assert.deepEqual(changed.problems, JSON.parse(checked.join('')));
  assert.equal('fixed' in changed || 'report' in changed, false);

  // A save that changes nothing prints nothing.
  w.save('guide.json', noAlt);
  await w.tick();
  assert.deepEqual(w.take(), []);

  w.remove('notes.json');
  await w.tick();
  const [removed] = w.take();
  assert.deepEqual({ ...removed, time: undefined }, { event: 'removed', file: notes, problems: [], time: undefined });

  // A new doc is a changed line, even when clean.
  w.save('new.json', clean);
  await w.tick();
  assert.deepEqual(w.take().map((o) => [o.event, o.file, o.problems.length]), [['changed', path.join(w.dir, 'new.json'), 0]]);
  assert.equal(await w.end(), 0);
});

test('watch --json --fix names what it fixed and prints no human lines', async () => {
  const w = await harness({ 'guide.json': clean }, { fix: true });
  w.take();
  w.save('guide.json', clean);
  await w.tick();
  const [changed, ...rest] = w.take();
  assert.equal(rest.length, 0);
  assert.equal(changed.event, 'changed');
  assert.deepEqual(changed.fixed, ['layout']);
  assert.deepEqual(changed.problems, []);
  assert.equal(await w.end(), 0);
});

test('watch --json --report names the page on the lines that wrote it', async () => {
  const page = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'watch-json-page-')), 'report.html');
  const w = await harness({ 'guide.json': clean }, { report: page });
  const [initial] = w.take();
  assert.equal(initial.report, page);
  w.save('guide.json', noAlt);
  await w.tick();
  const [changed] = w.take();
  assert.equal(changed.report, page);
  assert.equal(changed.problems.length, 1);
  assert.equal(await w.end(), 0);
  fs.rmSync(path.dirname(page), { recursive: true });
});
