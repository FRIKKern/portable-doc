// SPDX-License-Identifier: Apache-2.0
// search --serve: a folder's search over HTTP on 127.0.0.1, ranked as search ranks, rebuilt as a doc
// is saved, refusing a foreign Host header and long queries, and stopped by Ctrl-C.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEBOUNCE_MS } from './commands/watch.js';
import { main } from './index.js';
import { serveSearch } from './search-serve.js';

const bin = fileURLToPath(new URL('./bin/portable-doc.mjs', import.meta.url));
// The CLI refresh test must exercise the fallback even on a machine with prompt file events.
const silentWatch = 'data:text/javascript,' + encodeURIComponent("import fs from 'node:fs'; fs.watch = () => ({ close() {} });");
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'search-serve-')));
const doc = (blocks) => `${JSON.stringify({ blocks })}\n`;
fs.writeFileSync(path.join(dir, 'start.json'), doc([{ type: 'heading', level: 2, text: 'Install' }, { type: 'paragraph', text: 'Run npm install portable-doc to add the CLI.' }]));
fs.writeFileSync(path.join(dir, 'faq.json'), doc([{ type: 'heading', level: 2, text: 'Upgrading' }, { type: 'paragraph', text: 'When a newer release is out, install it again.' }]));
fs.writeFileSync(path.join(dir, 'notes.md'), '# Tides\n\nThe tide turns twice a day.\n');

let child;
let port;
let exited;

before(async () => {
  child = spawn(process.execPath, ['--import', silentWatch, bin, 'search', '--serve', dir, '--port', '0'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
  port = await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      const m = /^http:\/\/127\.0\.0\.1:(\d+)\/$/m.exec(out);
      if (m) resolve(Number(m[1]));
    });
    child.stderr.on('data', (d) => (out += d));
    exited.then(() => reject(new Error(`search --serve exited: ${out}`)));
  });
});
after(() => {
  if (child.exitCode === null) child.kill('SIGKILL');
  fs.rmSync(dir, { recursive: true, force: true });
});

/** GET `where` from the server with the Host header `host`; resolves to { status, headers, body }. */
const get = (where, host = `127.0.0.1:${port}`) =>
  new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: where, headers: { host } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
  });

test('search --serve prints its port, and /search answers as search --json ranks, with no CORS header', async () => {
  assert.ok(port > 0);
  const served = await get('/search?q=install');
  assert.equal(served.status, 200);
  assert.equal(served.headers['content-type'], 'application/json; charset=utf-8');
  assert.equal(served.headers['access-control-allow-origin'], undefined);
  const out = { stdout: '', stderr: '' };
  const status = await main(['search', 'install', dir, '--json'], { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t) });
  assert.equal(status, 0, out.stderr);
  assert.deepEqual(JSON.parse(served.body), JSON.parse(out.stdout));
  assert.equal(JSON.parse(served.body)[0].file, path.join(dir, 'start.json'));
  assert.equal(JSON.parse((await get('/search?q=install&n=1')).body).length, 1);
});

test('/health reports the doc count, notes included', async () => {
  const health = await get('/health');
  assert.equal(health.status, 200);
  const body = JSON.parse(health.body);
  assert.equal(body.docs, 3);
  assert.ok(!Number.isNaN(Date.parse(body.built)), body.built);
});

test('search and health catch edited, added, and renamed files without watch events', async () => {
  assert.deepEqual(JSON.parse((await get('/search?q=zeppelin')).body), []);
  const faq = path.join(dir, 'faq.json');
  const moved = path.join(dir, 'guides', 'tides.markdown');
  const note = path.join(dir, 'guides', 'airships.md');
  fs.writeFileSync(faq, doc([{ type: 'heading', level: 2, text: 'Zeppelin' }, { type: 'paragraph', text: 'A zeppelin floats.' }]));
  fs.mkdirSync(path.dirname(note));
  fs.renameSync(path.join(dir, 'notes.md'), moved);
  fs.writeFileSync(note, '# Airships\n\nA zeppelin is an airship.\n');
  let rows = [];
  for (let tries = 0; tries < 100 && rows.length < 2; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    rows = JSON.parse((await get('/search?q=zeppelin')).body);
  }
  assert.deepEqual(rows.map(({ file }) => file).sort(), [faq, note]);
  assert.deepEqual(JSON.parse((await get('/search?q=tide')).body).map(({ file }) => file), [moved]);
  assert.equal(JSON.parse((await get('/health')).body).docs, 4);
});

test('watch events share one debounced rebuild before the first poll', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'search-serve-watch-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'watch.json');
  fs.writeFileSync(file, 'one');
  const builds = [];
  let event;
  const ready = Promise.withResolvers();
  const stop = Promise.withResolvers();
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const done = serveSearch(folder, {
    port: 0,
    files: () => [file],
    build: (docs) => {
      builds.push(fs.readFileSync(docs[0], 'utf8'));
      return { docs: docs.length, rank: () => [] };
    },
    watch: (_folder, _options, callback) => {
      event = callback;
      return { close() {} };
    },
    io: { stdout: ready.resolve, stderr() {} },
    stopped: stop.promise,
  });
  try {
    await Promise.race([ready.promise, done]);
    fs.writeFileSync(file, 'two');
    event('change', 'watch.json');
    t.mock.timers.tick(DEBOUNCE_MS - 1);
    fs.writeFileSync(file, 'three');
    event('change', 'watch.json');
    t.mock.timers.tick(DEBOUNCE_MS - 1);
    assert.deepEqual(builds, ['one']);
    t.mock.timers.tick(1);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(builds, ['one', 'three']);

    // A late event for the same save does not rebuild an index that is already current.
    event('change', 'watch.json');
    t.mock.timers.tick(DEBOUNCE_MS);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(builds, ['one', 'three']);
  } finally {
    stop.resolve();
    assert.equal(await done, 0);
  }
});

test('a Host header other than 127.0.0.1 or localhost is refused with 403; localhost is answered', async () => {
  const evil = await get('/search?q=install', 'evil.example');
  assert.equal(evil.status, 403);
  assert.equal(JSON.parse(evil.body).error, 'this server answers 127.0.0.1 and localhost only');
  assert.equal((await get('/health', `evil.example:${port}`)).status, 403);
  assert.equal((await get('/health', `localhost:${port}`)).status, 200);
});

test('q over 500 characters, a blank q and n over 100 are refused', async () => {
  assert.equal((await get(`/search?q=${'a'.repeat(500)}`)).status, 200);
  const long = await get(`/search?q=${'a'.repeat(501)}`);
  assert.equal(long.status, 400);
  assert.equal(JSON.parse(long.body).error, 'q is over 500 characters');
  assert.equal((await get('/search?q=')).status, 400);
  assert.equal((await get('/search?q=install&n=101')).status, 400);
  assert.equal((await get('/search?q=install&n=0')).status, 400);
  assert.equal((await get('/nothing')).status, 404);
});

test('it listens on 127.0.0.1 only: no other address of this machine connects', async () => {
  const others = ['::1'].concat(Object.values(os.networkInterfaces()).flat().map((a) => a.address)).filter((a) => a !== '127.0.0.1' && !a.startsWith('fe80'));
  for (const address of new Set(others)) {
    const connected = await new Promise((resolve) => {
      const socket = net.connect({ host: address, port });
      socket.setTimeout(1000, () => (socket.destroy(), resolve(false)));
      socket.on('connect', () => (socket.destroy(), resolve(true)));
      socket.on('error', () => resolve(false));
    });
    assert.equal(connected, false, `${address}:${port} took a connection`);
  }
});

test('--port goes with --serve, and --serve takes one folder and no words', async () => {
  const run = async (args) => {
    const out = { stdout: '', stderr: '' };
    const status = await main(args, { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t) });
    return { status, ...out };
  };
  assert.match((await run(['search', 'install', dir, '--port', '0'])).stderr, /--port goes with --serve/);
  assert.match((await run(['search', 'install', dir, '--serve'])).stderr, /--serve takes one folder and no words/);
  assert.match((await run(['search', dir, '--serve', '--json'])).stderr, /--json does not go with --serve/);
});

test('Ctrl-C stops it with exit 0', async () => {
  child.kill('SIGINT');
  assert.deepEqual(await exited, { code: 0, signal: null });
});
