import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { preview, startPreview } from './preview.js';
import { load } from './shared.js';
import { HANG_MS } from '../../scripts/lib/hang.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-preview-folder-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const heading = (text) => JSON.stringify({ blocks: [{ type: 'heading', level: 2, text }] });
const renderHtml = async (doc) => ({ html: `<p>${doc.blocks?.[0]?.text}</p>` });
const io = { stdout() {}, stderr() {} };
const page = async (url) => (await fetch(url)).text();

/** A raw request, so the path and Host go out exactly as written. */
const raw = (url, { method = 'GET', target, host }) =>
  new Promise((resolve, reject) => {
    const { port } = new URL(url);
    const req = http.request({ host: '127.0.0.1', port, method, path: target, headers: host ? { host } : {} }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });

const waitFor = async (check, ms = HANG_MS) => {
  const end = Date.now() + ms; // hang deadline: only stops a wait that would never end
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out'); // hang deadline
    await new Promise((r) => setTimeout(r, 50));
  }
};

test('a folder preview lists its docs at /, serves each at /doc/<name>, 404s anything else, and follows docs added and deleted', async () => {
  const folder = fs.mkdtempSync(path.join(tmp, 'docs-'));
  fs.writeFileSync(path.join(folder, 'one.json'), heading('One'));
  fs.writeFileSync(path.join(folder, 'two words.json'), 'not json');
  fs.writeFileSync(path.join(folder, 'notes.txt'), 'secret');
  fs.writeFileSync(path.join(path.dirname(folder), 'x.json'), heading('Outside'));
  const session = await startPreview({ file: folder, port: 0, load, renderHtml, io });
  try {
    const index = await page(session.url);
    assert.match(index, /<a href="\/doc\/one\.json">one\.json<\/a> <span>ok<\/span>/);
    assert.match(index, /<a href="\/doc\/two%20words\.json">two words\.json<\/a> <span>1 error<\/span>/);
    assert.doesNotMatch(index, /notes\.txt|x\.json/);

    const one = await fetch(new URL('/doc/one.json', session.url));
    assert.equal(one.status, 200);
    assert.match(one.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.match(await one.text(), /<p>One<\/p>/);
    assert.match(await page(new URL('/doc/two%20words.json', session.url)), /1 problem, so this version is not shown/);

    const targets = ['/doc/..%2fx', '/doc/..%2fx.json', '/doc/../x.json', '/doc/%2e%2e%2fx.json', '/doc/notes.txt', '/doc/one%2ejson', '/doc/', '/doc/one.json/', '/doc/one.json?x=1', '/one.json'];
    for (const target of targets) assert.equal(await raw(session.url, { target }), 404, target);
    assert.equal(await raw(session.url, { method: 'POST', target: '/doc/one.json' }), 404);
    assert.equal(await raw(session.url, { target: '/doc/one.json', host: 'evil.example' }), 404, 'a foreign Host header');

    fs.writeFileSync(path.join(folder, 'three.json'), heading('Three'));
    await waitFor(async () => /<a href="\/doc\/three\.json">three\.json<\/a> <span>ok<\/span>/.test(await page(session.url)));
    assert.match(await page(new URL('/doc/three.json', session.url)), /<p>Three<\/p>/);

    fs.unlinkSync(path.join(folder, 'one.json'));
    await waitFor(async () => !(await page(session.url)).includes('one.json'));
    assert.equal(await raw(session.url, { target: '/doc/one.json' }), 404);
  } finally {
    await session.close();
  }
});

test('the preview command takes a folder, not refusing it as an unreadable file', async (t) => {
  const folder = fs.mkdtempSync(path.join(tmp, 'cmd-'));
  const before = new Set(process.listeners('SIGTERM'));
  const starts = [];
  const start = async (options) => (starts.push(options.file), { url: 'http://127.0.0.1:1/', close: async () => {} });
  let out = '';
  let serving;
  const served = new Promise((resolve) => (serving = resolve));
  const done = preview([folder], {}, { stdout: (s) => ((out += s), serving()), stderr: (s) => ((out += s), serving()) }, { load, renderHtml, UsageError: Error, start });
  await served;
  await new Promise((r) => setImmediate(r)); // preview listens for the signal right after it prints the URL
  const stop = process.listeners('SIGTERM').find((listener) => !before.has(listener));
  t.after(() => stop && process.off('SIGTERM', stop));
  assert.equal(out, `Previewing ${folder} at http://127.0.0.1:1/ (Ctrl-C stops)\n`);
  stop();
  assert.equal(await done, 0);
  assert.deepEqual(starts, [folder]);
});

test('a folder preview follows docs added, changed and deleted when the watch never reports them', async () => {
  const folder = fs.mkdtempSync(path.join(tmp, 'unreported-'));
  fs.writeFileSync(path.join(folder, 'one.json'), heading('One'));
  // A watch that never reports: what a starved fseventsd looked like on a busy Mac, its events held past two minutes.
  const watch = () => Object.assign(new EventEmitter(), { close() {} });
  const session = await startPreview({ file: folder, port: 0, load, renderHtml, io, watch });
  try {
    assert.match(await page(new URL('/doc/one.json', session.url)), /<p>One<\/p>/);
    fs.writeFileSync(path.join(folder, 'two.json'), heading('Two'));
    await waitFor(async () => /<a href="\/doc\/two\.json">two\.json<\/a> <span>ok<\/span>/.test(await page(session.url)));
    assert.match(await page(new URL('/doc/two.json', session.url)), /<p>Two<\/p>/);
    fs.writeFileSync(path.join(folder, 'one.json'), heading('One, saved again'));
    await waitFor(async () => (await page(new URL('/doc/one.json', session.url))).includes('<p>One, saved again</p>'));
    fs.unlinkSync(path.join(folder, 'two.json'));
    await waitFor(async () => !(await page(session.url)).includes('two.json'));
    assert.equal(await raw(session.url, { target: '/doc/two.json' }), 404);
  } finally {
    await session.close();
  }
});

test('with the poll off, the watch alone carries a folder: a reported name syncs that doc, an unnamed event rescans', async () => {
  const folder = fs.mkdtempSync(path.join(tmp, 'watched-'));
  fs.writeFileSync(path.join(folder, 'one.json'), heading('One'));
  let report;
  const watch = (_folder, listener) => ((report = listener), Object.assign(new EventEmitter(), { close() {} }));
  const session = await startPreview({ file: folder, port: 0, load, renderHtml, io, watch, pollMs: Infinity });
  try {
    fs.writeFileSync(path.join(folder, 'two.json'), heading('Two'));
    report('rename', 'two.json');
    await waitFor(async () => /<a href="\/doc\/two\.json">two\.json<\/a> <span>ok<\/span>/.test(await page(session.url)));
    fs.unlinkSync(path.join(folder, 'one.json'));
    report('rename', null);
    await waitFor(async () => !(await page(session.url)).includes('one.json'));
    assert.equal(await raw(session.url, { target: '/doc/one.json' }), 404);
  } finally {
    await session.close();
  }
});

test('a folder poll faster than the debounce (pollMs: 50) does not livelock and still picks up added docs', async () => {
  const folder = fs.mkdtempSync(path.join(tmp, 'fast-poll-'));
  fs.writeFileSync(path.join(folder, 'one.json'), heading('One'));
  let report;
  const watch = (_folder, listener) => ((report = listener), Object.assign(new EventEmitter(), { close() {} }));
  const session = await startPreview({ file: folder, port: 0, load, renderHtml, io, watch, pollMs: 50 });
  try {
    // Arm the debounce via watch for one.json while poll discovers two.json before it fires.
    fs.writeFileSync(path.join(folder, 'one.json'), heading('One updated'));
    fs.writeFileSync(path.join(folder, 'two.json'), heading('Two added'));
    report('change', 'one.json');
    await waitFor(async () => /<a href="\/doc\/two\.json">two\.json<\/a> <span>ok<\/span>/.test(await page(session.url)));
    assert.match(await page(new URL('/doc/one.json', session.url)), /<p>One updated<\/p>/);
    assert.match(await page(new URL('/doc/two.json', session.url)), /<p>Two added<\/p>/);
  } finally {
    await session.close();
  }
});

test('a folder watch reporting outside or non-direct names like ../secret.json is ignored without an infinite poll reload loop', async () => {
  const parent = fs.mkdtempSync(path.join(tmp, 'parent-'));
  const folder = path.join(parent, 'docs');
  fs.mkdirSync(path.join(folder, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(parent, 'secret.json'), heading('Secret'));
  fs.writeFileSync(path.join(folder, 'sub', 'nested.json'), heading('Nested'));
  fs.writeFileSync(path.join(folder, 'one.json'), heading('One'));

  const loaded = [];
  const trackingLoad = (at) => (loaded.push(at), load(at));
  let report;
  const watch = (_folder, listener) => ((report = listener), Object.assign(new EventEmitter(), { close() {} }));
  const session = await startPreview({ file: folder, port: 0, load: trackingLoad, renderHtml, io, watch, pollMs: 50 });
  try {
    assert.deepEqual(loaded, [path.join(folder, 'one.json')]);
    report('rename', '../secret.json');
    report('rename', 'sub/nested.json');
    report('rename', '..');
    report('rename', '.');
    report('rename', '');
    // Let debounce (120ms) and several poll intervals (50ms) pass; none of those names should load or loop.
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(loaded, [path.join(folder, 'one.json')]);
    const index = await page(session.url);
    assert.doesNotMatch(index, /secret\.json|nested\.json/);

    // A direct child still works normally and loads only once across further poll cycles.
    fs.writeFileSync(path.join(folder, 'two.json'), heading('Two'));
    await waitFor(async () => /<a href="\/doc\/two\.json">two\.json<\/a> <span>ok<\/span>/.test(await page(session.url)));
    await new Promise((r) => setTimeout(r, 250));
    assert.deepEqual(loaded, [path.join(folder, 'one.json'), path.join(folder, 'two.json')]);
  } finally {
    await session.close();
  }
});

test('steady folder watch events for an unrelated file cannot postpone a poll-discovered refresh past the debounce window', async (t) => {
  const folder = fs.mkdtempSync(path.join(tmp, 'no-starve-'));
  const one = path.join(folder, 'one.json');
  fs.writeFileSync(one, heading('One'));
  fs.writeFileSync(path.join(folder, 'unrelated.json'), heading('Unrelated'));

  let oneLoads = 0;
  const trackingLoad = (at) => (at === one && oneLoads++, load(at));
  let report;
  const watch = (_folder, listener) => ((report = listener), Object.assign(new EventEmitter(), { close() {} }));

  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  // Step in 10ms ticks so nested setTimeout calls inside interval callbacks see their real firing time.
  const advance = (ms) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 10) t.mock.timers.tick(10);
  };
  const session = await startPreview({ file: folder, port: 0, load: trackingLoad, renderHtml, io, watch, pollMs: 50 });
  let chatter = null;
  try {
    assert.equal(oneLoads, 1);

    // Watch chatter already holds the debounce timer when poll discovers one.json changed.
    report('change', 'unrelated.json');
    chatter = setInterval(() => report('change', 'unrelated.json'), 40);
    fs.writeFileSync(one, heading('One, save 1'));
    // t=40 watch resets timer to 160; t=50 poll pins timer at 160; t=80/120 watch cannot push it past 160.
    advance(160);
    await new Promise((r) => setImmediate(r));
    assert.equal(oneLoads, 2, 'poll-discovered change refreshed at the 160ms deadline despite 40ms watch chatter');

    // Poll arms a fresh timer before further 40ms watch chatter arrives.
    clearInterval(chatter);
    chatter = null;
    fs.writeFileSync(one, heading('One, save 2 (longer)'));
    // Advance 40ms to t=200 (poll runs and arms pinned timer for t=320), then resume 40ms watch chatter.
    advance(40);
    chatter = setInterval(() => report('change', 'unrelated.json'), 40);
    advance(120);
    await new Promise((r) => setImmediate(r));
    assert.equal(oneLoads, 3, 'poll-armed timer fired after 120ms despite 40ms watch chatter');

    clearInterval(chatter);
    chatter = null;
    t.mock.timers.reset();
    assert.match(await page(new URL('/doc/one.json', session.url)), /<p>One, save 2 \(longer\)<\/p>/);
  } finally {
    if (chatter) clearInterval(chatter);
    t.mock.timers.reset();
    await session.close();
  }
});
