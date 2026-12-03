// SPDX-License-Identifier: Apache-2.0
// watch --report: report's health page is written after the first check, rewritten after a save only
// when the report's data changes, and never checked itself, even when it lies inside the watched
// folder. Driven over a temp folder with a fake watcher and a fake clock.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { watchFolder } from './commands/watch.js';

const text = (value) => [{ type: 'text', value }];
const heading = (id, level, value) => ({ type: 'heading', id, level, content: text(value) });
const para = (value) => ({ type: 'paragraph', content: text(value) });
const clean = { title: 'Harbour', blocks: [heading('harbour', 2, 'Harbour'), para('Boats leave at noon.')] };
// An h2 then an h4: lint's heading-jump.
const jumpy = { title: 'Harbour', blocks: [heading('harbour', 2, 'Harbour'), para('Boats leave at noon.'), heading('tides', 4, 'Tides'), para('The tide turns at one.')] };

/** watch --report over a temp folder holding `docs`, with a fake watcher and clock; `report` is a name in the folder or a path. */
async function harness(docs, { report = null, ...opts } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-report-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-report-out-'));
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  const page = report === null ? path.join(outside, 'report.html') : path.join(dir, report);
  // Every write watch makes to the page, counted from the start.
  const write = fs.writeFileSync;
  let writes = 0;
  fs.writeFileSync = (file, data, options) => (file === page && writes++, write(file, data, options));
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
  const done = watchFolder(dir, { noConfig: true, report: page, ...opts }, { stdout: (t) => void out.push(t), stderr: (t) => void out.push(`stderr: ${t}`) }, { watch, clock, stopped });
  await Promise.race([ready, done]);
  out.length = 0;
  return {
    dir,
    page,
    out,
    writes: () => writes,
    pending: () => timers.size,
    /** An editor's save: the doc written, then its change event. */
    save(name, doc) {
      write(path.join(dir, name), JSON.stringify(doc));
      listener('change', name);
    },
    event: (name) => listener('change', name),
    /** Let the 150 ms pass. */
    async tick() {
      const due = [...timers.values()];
      timers.clear();
      await Promise.all(due.map((fn) => fn()));
    },
    async end() {
      stop();
      const code = await done;
      fs.writeFileSync = write;
      fs.rmSync(dir, { recursive: true });
      fs.rmSync(outside, { recursive: true });
      return code;
    },
  };
}

test('watch --report writes the page once, rewrites it with a new lint problem, and leaves it alone on a save that changes nothing', async () => {
  const w = await harness({ 'guide.json': clean, 'notes.json': clean });
  assert.equal(w.writes(), 1, 'written once after the first check');
  const first = fs.readFileSync(w.page, 'utf8');
  assert.match(first, /<h1>Docs report<\/h1>/);
  assert.match(first, /2 docs; problems: validate 0, lint 0, links 0/);
  assert.doesNotMatch(first, /http-equiv="refresh"/, 'no meta refresh without --report-refresh');

  w.save('guide.json', jumpy);
  await w.tick();
  assert.equal(w.writes(), 2, 'rewritten once: the report gained a problem');
  const second = fs.readFileSync(w.page, 'utf8');
  assert.match(second, /problems: validate 0, lint 1, links 0/);
  assert.match(second, /<code>lint heading-jump<\/code>/);

  // The writer saves the same doc again: the check prints nothing and the page is not touched.
  const { mtimeMs } = fs.statSync(w.page);
  w.out.length = 0;
  w.save('guide.json', jumpy);
  await w.tick();
  assert.equal(w.writes(), 2, 'not rewritten: the report data is the same');
  assert.equal(fs.statSync(w.page).mtimeMs, mtimeMs);
  assert.equal(fs.readFileSync(w.page, 'utf8'), second);
  assert.deepEqual(w.out, []);

  // Fixed again: rewritten clean.
  w.save('guide.json', clean);
  await w.tick();
  assert.equal(w.writes(), 3);
  assert.match(fs.readFileSync(w.page, 'utf8'), /problems: validate 0, lint 0, links 0/);
  assert.equal(await w.end(), 0);
});

test('watch --report-refresh gives the page a 5 second meta refresh', async () => {
  const w = await harness({ 'guide.json': clean }, { reportRefresh: true });
  assert.match(fs.readFileSync(w.page, 'utf8'), /<meta http-equiv="refresh" content="5">/);
  assert.equal(await w.end(), 0);
});

test('a report page inside the watched folder is not checked, so writing it does not loop', async () => {
  for (const name of ['report.html', 'health.json']) {
    const w = await harness({ 'guide.json': clean }, { report: name });
    assert.equal(w.writes(), 1, name);
    // The change event the page's own write causes: no check, no rewrite, nothing waiting.
    w.event(name);
    assert.equal(w.pending(), 0, `${name}: its change does not queue a check`);
    await w.tick();
    assert.equal(w.writes(), 1, name);
    assert.deepEqual(w.out, [], name);
    w.save('guide.json', jumpy);
    await w.tick();
    assert.equal(w.writes(), 2, name);
    assert.match(fs.readFileSync(w.page, 'utf8'), /1 doc; /, `${name}: the page counts the doc, not itself`);
    assert.equal(await w.end(), 0);
  }
});

test('a page left from an earlier run inside the folder is not read as a doc', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-report-left-'));
  fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify(clean));
  fs.writeFileSync(path.join(dir, 'health.json'), '<!doctype html>');
  const out = [];
  let stop;
  const stopped = new Promise((resolve) => (stop = resolve));
  const watch = () => (stop(), { close() {}, on() {} });
  const code = await watchFolder(dir, { noConfig: true, report: path.join(dir, 'health.json') }, { stdout: (t) => void out.push(t), stderr: () => {} }, { watch, clock: globalThis, stopped });
  assert.equal(code, 0);
  assert.deepEqual(out, ['total: 0 problems in 0 of 1 doc\n']);
  assert.match(fs.readFileSync(path.join(dir, 'health.json'), 'utf8'), /1 doc; /);
  fs.rmSync(dir, { recursive: true });
});

test('watch --report-refresh without --report, and --report -, are usage errors', async () => {
  const io = { stdout: () => {}, stderr: () => {} };
  const stopped = new Promise(() => {});
  await assert.rejects(watchFolder('.', { noConfig: true, reportRefresh: true }, io, { stopped }), /--report-refresh needs --report/);
  await assert.rejects(watchFolder('.', { noConfig: true, report: '-' }, io, { stopped }), /--report takes a file/);
});
