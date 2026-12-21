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
const preload = (source) => 'data:text/javascript,' + encodeURIComponent(source);
// The CLI refresh test must exercise the fallback even on a machine with prompt file events.
const silentWatch = preload("import fs from 'node:fs'; fs.watch = () => ({ close() {} });");
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'search-serve-')));
const doc = (blocks) => `${JSON.stringify({ blocks })}\n`;
fs.writeFileSync(path.join(dir, 'start.json'), doc([{ type: 'heading', level: 2, text: 'Install' }, { type: 'paragraph', text: 'Run npm install portable-doc to add the CLI.' }]));
fs.writeFileSync(path.join(dir, 'faq.json'), doc([{ type: 'heading', level: 2, text: 'Upgrading' }, { type: 'paragraph', text: 'When a newer release is out, install it again.' }]));
fs.writeFileSync(path.join(dir, 'notes.md'), '# Tides\n\nThe tide turns twice a day.\n');

let child;
let port;
let exited;

async function startSearch(cwd, folder, args = [], imports = []) {
  const child = spawn(process.execPath, ['--import', silentWatch, ...imports.flatMap((url) => ['--import', url]), bin, 'search', '--serve', folder, '--port', '0', ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  const exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
  const port = await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      const m = /^http:\/\/127\.0\.0\.1:(\d+)\/$/m.exec(out);
      if (m) resolve(Number(m[1]));
    });
    child.stderr.on('data', (d) => (out += d));
    child.on('error', reject);
    exited.then(() => reject(new Error(`search --serve exited: ${out}`)));
  });
  return { child, exited, port };
}

before(async () => {
  ({ child, exited, port } = await startSearch(dir, dir));
});
after(() => {
  if (child.exitCode === null) child.kill('SIGKILL');
  fs.rmSync(dir, { recursive: true, force: true });
});

/** GET `where` from the server with the Host header `host`; resolves to { status, headers, body }. */
const getAt = (port, where, host = `127.0.0.1:${port}`) =>
  new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: where, headers: { host } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
  });
const get = (where, host) => getAt(port, where, host);
const getJson = async (port, where) => JSON.parse((await getAt(port, where)).body);

/**
 * Read until `matches` holds, every 100 ms, at most 300 times; gives the last value either way, for the assertion.
 * Changes reach the server by its 2 s poll, not by file events (the server here gets an fs.watch that sends none,
 * since a loaded Mac's fseventsd delivers them late or never), and a poll's rebuild on a busy runner can take
 * seconds more: 30 s, not 10, so only a server that never catches up fails.
 */
async function until(read, matches) {
  let value = await read();
  for (let tries = 0; tries < 300 && !matches(value); tries++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    value = await read();
  }
  return value;
}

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
  const rows = await until(() => getJson(port, '/search?q=zeppelin'), (rows) => rows.length === 2);
  assert.deepEqual(rows.map(({ file }) => file).sort(), [faq, note]);
  assert.deepEqual(JSON.parse((await get('/search?q=tide')).body).map(({ file }) => file), [moved]);
  assert.equal(JSON.parse((await get('/health')).body).docs, 4);
});

test('polls reuse config and glossary reads until configuration inputs change', async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'search-serve-config-')));
  const folder = path.join(root, 'docs');
  const config = path.join(root, 'portable-doc.json');
  const shared = path.join(root, 'shared.json');
  const terms = path.join(root, 'terms.json');
  const log = path.join(root, 'reads.log');
  const note = path.join(folder, 'note.md');
  const hidden = path.join(folder, 'hidden.md');
  fs.mkdirSync(folder);
  fs.writeFileSync(config, '{"extends":"shared.json"}');
  fs.writeFileSync(shared, '{"lint":{"terms":"terms.json"},"exclude":["docs/hidden.md"]}');
  fs.writeFileSync(terms, '{"e-mail":"email"}');
  fs.writeFileSync(note, 'A ferry.');
  fs.writeFileSync(hidden, 'A compass.');
  const countReads = preload(`
    import fs from 'node:fs';
    const tracked = new Set(${JSON.stringify([config, shared, terms])});
    const log = ${JSON.stringify(log)};
    const open = fs.openSync;
    fs.openSync = function (file, ...args) {
      if (tracked.has(file)) fs.appendFileSync(log, file + '\\n');
      return open.call(this, file, ...args);
    };
    const readdir = fs.readdirSync;
    fs.readdirSync = function (dir, ...args) {
      if (dir === ${JSON.stringify(folder)}) fs.appendFileSync(log, 'scan\\n');
      return readdir.call(this, dir, ...args);
    };
  `);
  const server = await startSearch(root, folder, [], [countReads]);
  t.after(async () => {
    server.child.kill('SIGKILL');
    await server.exited;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const rows = (q) => getJson(server.port, `/search?q=${q}`);
  const logLines = () => fs.readFileSync(log, 'utf8').trimEnd().split('\n');
  const reads = (lines) => lines.filter((line) => line !== 'scan');
  const scans = (lines) => lines.length - reads(lines).length;
  const startup = logLines();
  for (const file of [config, shared, terms]) assert.ok(reads(startup).includes(file));

  assert.ok(scans(await until(logLines, (lines) => scans(lines) > scans(startup))) > scans(startup));
  assert.deepEqual(await rows('compass'), []);
  assert.deepEqual(reads(logLines()), reads(startup), 'an idle poll reuses the parsed config');

  fs.writeFileSync(terms, '{"e-mail":"email","web-site":"website"}');
  const glossaryReads = () => reads(logLines()).slice(reads(startup).length);
  assert.ok((await until(glossaryReads, (files) => files.includes(terms))).includes(terms), 'a changed glossary reloads the config');

  fs.writeFileSync(shared, '{"lint":{"terms":"terms.json"}}');
  assert.deepEqual((await until(() => rows('compass'), (rows) => rows.length > 0)).map(({ file }) => file), [hidden]);
});

test('--serve --index rejects a replaced doc with the same size and mtime on later polls too', async (t) => {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'search-serve-index-')));
  const saved = path.join(folder, 'search.json');
  const file = path.join(folder, 'note.md');
  const other = path.join(folder, 'other.md');
  const tmp = path.join(folder, 'note.tmp');
  const time = new Date('2026-01-01T00:00:00Z');
  fs.writeFileSync(file, 'A ferry.');
  fs.utimesSync(file, time, time);
  fs.writeFileSync(other, 'A harbour.');
  let err = '';
  assert.equal(await main(['index', folder, '-o', saved], { stdout() {}, stderr: (text) => (err += text) }), 0, err);
  const server = await startSearch(folder, folder, ['--index', saved]);
  t.after(async () => {
    server.child.kill('SIGKILL');
    await server.exited;
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const rows = async (q) => (await getJson(server.port, `/search?q=${q}`)).map(({ file }) => file);
  const health = () => getJson(server.port, '/health');
  assert.deepEqual(await rows('ferry'), [file]);
  const before = fs.statSync(file);
  fs.writeFileSync(tmp, 'A crane.');
  fs.utimesSync(tmp, time, time);
  fs.renameSync(tmp, file);
  const after = fs.statSync(file);
  assert.equal(after.size, before.size);
  assert.equal(after.mtimeMs, before.mtimeMs);
  assert.notEqual(after.ino, before.ino);

  assert.deepEqual(await until(() => rows('crane'), (rows) => rows.length > 0), [file]);
  assert.deepEqual(await rows('ferry'), []);
  const { built } = await health();
  fs.utimesSync(other, time, time);
  assert.notEqual((await until(health, (current) => current.built !== built)).built, built);
  assert.deepEqual(await rows('crane'), [file]);
  assert.deepEqual(await rows('ferry'), []);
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
    inputs: () => ({ files: [file] }),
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
