// SPDX-License-Identifier: Apache-2.0
// watch --report: the folder's report page is written after the first check, rewritten after a save
// only when the report's data changed, and its own write is never checked, even inside the folder.
// Driven over a temp folder with a fake watcher and a fake clock.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { watchFolder } from './commands/watch.js';

const clean = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Boats leave at noon.' }] }] };
const noAlt = { blocks: [{ type: 'image', src: 'https://example.com/harbour.png' }] };
const OLD = new Date('2001-01-01T00:00:00Z');

/** watch --report over a temp folder holding `docs`, the page at `page` under it, with a fake watcher and clock. */
async function harness(docs, page, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-report-'));
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  const report = path.join(dir, page);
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
  const io = { stdout: (t) => void out.push(t), stderr: (t) => void out.push(`stderr: ${t}`) };
  const done = watchFolder(dir, { noConfig: true, report, ...opts }, io, { watch, clock, stopped });
  await Promise.race([ready, done]);
  return {
    dir,
    report,
    out,
    done,
    pending: () => timers.size,
    page: () => fs.readFileSync(report, 'utf8'),
    /** Set the page's mtime far back, so a rewrite shows. */
    age: () => fs.utimesSync(report, OLD, OLD),
    mtime: () => fs.statSync(report).mtimeMs,
    save(name, doc) {
      fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
      listener('change', name);
    },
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

test('watch --report writes the page once, rewrites it when a save adds a problem, and leaves it alone when nothing changed', async () => {
  const w = await harness({ 'guide.json': clean }, 'report.html');
  assert.match(w.page(), /<h1>Docs report<\/h1>/, 'the page is written after the first check');
  assert.match(w.page(), /1 doc; problems: validate 0, lint 0, links 0/);
  assert.doesNotMatch(w.page(), /http-equiv="refresh"/, 'no meta refresh without --report-refresh');

  w.age();
  w.save('guide.json', noAlt);
  assert.equal(await w.tick(), 1, 'the page is written once');
  assert.notEqual(w.mtime(), OLD.getTime(), 'the page is rewritten');
  assert.match(w.page(), /lint image-alt/, 'with the new problem');
  assert.match(w.page(), /problems: validate 0, lint 1, links 0/);

  w.age();
  w.save('guide.json', noAlt);
  assert.equal(await w.tick(), 0, 'a save that changes nothing writes nothing');
  assert.equal(w.mtime(), OLD.getTime(), "the page's mtime is unchanged");

  w.save('guide.json', clean);
  assert.equal(await w.tick(), 1);
  assert.match(w.page(), /problems: validate 0, lint 0, links 0/, 'the fix shows');
  assert.equal(await w.end(), 0);
});

test('a report page inside the watched folder is not checked, even when it is named .json', async () => {
  const w = await harness({ 'guide.json': clean }, 'health.json');
  assert.ok(fs.existsSync(w.report));
  w.age();
  w.event('health.json'); // the change event the page's own write causes
  assert.equal(w.pending(), 0, 'its own write schedules no check');
  assert.equal(await w.tick(), 0);
  assert.equal(w.mtime(), OLD.getTime(), 'so it is not written again: no loop');
  assert.ok(!w.out.join('').includes('health.json'), 'and never reported as a doc');
  assert.equal(await w.end(), 0);
});

test('--report-refresh adds a 5 second meta refresh', async () => {
  const w = await harness({ 'guide.json': clean }, 'report.html', { reportRefresh: true });
  assert.match(w.page(), /<meta http-equiv="refresh" content="5">/);
  assert.equal(await w.end(), 0);
});

test('--report never overwrites a doc, and --report-refresh needs --report', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-report-'));
  const guide = path.join(dir, 'guide.json');
  fs.writeFileSync(guide, JSON.stringify(clean));
  const io = { stdout() {}, stderr() {} };
  const never = { watch: () => assert.fail('not watched'), clock: globalThis, stopped: new Promise(() => {}) };
  await assert.rejects(watchFolder(dir, { noConfig: true, report: guide }, io, never), /--report would overwrite a doc/);
  assert.equal(fs.readFileSync(guide, 'utf8'), JSON.stringify(clean), 'the doc is untouched');
  await assert.rejects(watchFolder(dir, { noConfig: true, reportRefresh: true }, io, never), /--report-refresh needs --report/);
  fs.rmSync(dir, { recursive: true });
});
