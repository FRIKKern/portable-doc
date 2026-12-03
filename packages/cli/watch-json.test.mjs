// SPDX-License-Identifier: Apache-2.0
// watch --json: one JSON object per line, an initial line per doc, then a changed line per save that
// changes something and a removed line per doc that goes away; its problems are check --json's rows.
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
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

/** watch --json over a temp folder holding `docs`, with a fake watcher and clock; `lines()` parses what it printed since the last call. */
async function harness(docs, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-json-'));
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), typeof doc === 'string' ? doc : JSON.stringify(doc));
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
  const done = watchFolder(dir, { noConfig: true, json: true, ...opts }, { stdout: (t) => void out.push(t), stderr() {} }, { watch, clock, stopped });
  await ready;
  return {
    dir,
    /** Each write since the last call: one line ending in a newline, parsed. */
    lines() {
      const taken = out.splice(0);
      for (const t of taken) assert.match(t, /^[^\n]*\n$/, 'each write is exactly one line');
      return taken.map((t) => JSON.parse(t));
    },
    save(name, doc) {
      fs.writeFileSync(path.join(dir, name), typeof doc === 'string' ? doc : JSON.stringify(doc));
      listener('change', name);
    },
    event: (name) => listener('rename', name),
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

/** What check --json prints for one doc. */
async function checkRows(file) {
  let stdout = '';
  await main(['check', file, '--json', '--no-config'], { stdout: (t) => void (stdout += t), stderr() {}, stdinIsTTY: true, stdoutIsTTY: false });
  return JSON.parse(stdout);
}

test('watch --json prints an initial line per doc, a changed line with check --json rows, nothing for an unchanged save, and a removed line', async () => {
  const w = await harness({ 'guide.json': clean, 'notes.json': noAlt });
  const guide = path.join(w.dir, 'guide.json');
  const notes = path.join(w.dir, 'notes.json');

  const initial = w.lines();
  assert.deepEqual(initial.map((l) => [l.event, l.file]).sort(), [['initial', guide], ['initial', notes]]);
  for (const l of initial) assert.match(l.time, ISO);
  const byFile = Object.fromEntries(initial.map((l) => [l.file, l]));
  assert.deepEqual(byFile[guide].problems, []);
  assert.deepEqual(byFile[notes].problems, await checkRows(notes), 'the rows check --json prints');
  assert.ok(!('fixed' in byFile[guide]) && !('report' in byFile[guide]), 'no fixed or report without --fix or --report');

  w.save('guide.json', noAlt);
  await w.tick();
  const [changed, ...rest] = w.lines();
  assert.deepEqual(rest, [], 'one line for the save, and no human total');
  assert.equal(changed.event, 'changed');
  assert.equal(changed.file, guide);
  assert.deepEqual(changed.problems, await checkRows(guide));
  assert.deepEqual(changed.problems.map((p) => [p.check, p.rule]), [['lint', 'image-alt']]);
  assert.deepEqual(Object.keys(changed), ['event', 'file', 'problems', 'time']);

  w.save('guide.json', noAlt);
  await w.tick();
  assert.deepEqual(w.lines(), [], 'a save that changes nothing prints nothing');

  w.save('guide.json', '{ "blocks": [');
  await w.tick();
  const [broken] = w.lines();
  assert.deepEqual(broken.problems.map((p) => [p.file, p.check, p.rule]), [[guide, 'read', 'json']]);
  assert.deepEqual(broken.problems, await checkRows(guide), 'a doc that is not JSON is the read row check --json prints');

  fs.rmSync(notes);
  w.event('notes.json');
  await w.tick();
  const lines = w.lines();
  assert.deepEqual(lines.map((l) => [l.event, l.file, l.problems]), [['removed', notes, []]]);
  assert.match(lines[0].time, ISO);

  assert.equal(await w.end(), 0);
});

test('watch --json --fix names what it tidied in fixed, and prints nothing for its own write', async () => {
  const w = await harness({ 'guide.json': `${JSON.stringify(clean, null, 2)}\n` }, { fix: true });
  const guide = path.join(w.dir, 'guide.json');
  assert.deepEqual(w.lines().map((l) => [l.event, l.problems, 'fixed' in l]), [['initial', [], false]]);

  w.save('guide.json', clean); // one line: format --write lays it out again
  await w.tick();
  const lines = w.lines();
  assert.deepEqual(lines.map((l) => [l.event, l.file, l.problems, l.fixed]), [['changed', guide, [], ['layout']]]);

  w.event('guide.json'); // the change event --fix's own write causes
  await w.tick();
  assert.deepEqual(w.lines(), []);
  assert.equal(await w.end(), 0);
});

test('watch --json --report names the page on the lines whose save rewrote it', async () => {
  const page = path.join(os.tmpdir(), `watch-json-report-${process.pid}.html`);
  const w = await harness({ 'guide.json': clean }, { report: page });
  const guide = path.join(w.dir, 'guide.json');
  assert.deepEqual(w.lines().map((l) => [l.event, l.file, l.report]), [['initial', guide, page]]);

  w.save('guide.json', noAlt);
  await w.tick();
  assert.deepEqual(w.lines().map((l) => [l.event, l.report, l.problems.length]), [['changed', page, 1]]);
  assert.equal(await w.end(), 0);
  fs.rmSync(page, { force: true });
});
