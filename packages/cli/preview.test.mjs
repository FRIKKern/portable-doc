import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { CLOSE_GRACE_MS, closeGraceMs, MAX_GRACE_MS, preview, startPreview } from './preview.js';
import { load as loadFile } from './shared.js';
import { HANG_MS } from '../../scripts/lib/hang.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-preview-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const heading = (text) => JSON.stringify({ blocks: [{ type: 'heading', level: 2, text }] });
let n = 0;
const docFile = (content) => {
  const file = path.join(tmp, `doc-${++n}.json`);
  fs.writeFileSync(file, content);
  return file;
};

/**
 * Start `portable-doc preview <file> --port 0`; resolves to { url, child, exited } once it prints its URL.
 * Its stop waits up to HANG_MS for open streams to take their end, so a slow machine cannot cut one.
 */
function start(file) {
  const env = { ...process.env, PORTABLE_DOC_CLOSE_GRACE_MS: String(HANG_MS) };
  const child = spawn(process.execPath, [bin, 'preview', file, '--port', '0'], { stdio: ['ignore', 'pipe', 'pipe'], env });
  const exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
  after(() => child.exitCode === null && child.kill('SIGKILL'));
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      const url = /http:\/\/127\.0\.0\.1:\d+\//.exec(out)?.[0];
      if (url) resolve({ url, child, exited });
    });
    child.stderr.on('data', (d) => (out += d));
    exited.then(() => reject(new Error(`preview exited: ${out}`)));
  });
}

const page = async (url) => (await fetch(url)).text();

/** Open /events and resolve once an event named `name` arrives (or reject after `ms`). */
async function nextEvent(url, name, ms = HANG_MS) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  const res = await fetch(new URL('/events', url), { signal: ac.signal });
  assert.equal(res.headers.get('content-type'), 'text/event-stream');
  const reader = res.body.getReader();
  const ready = (async () => {
    let seen = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw new Error(`stream ended: ${seen}`);
      seen += Buffer.from(value).toString();
      if (seen.includes(`event: ${name}\n`)) return seen;
    }
  })();
  return {
    // Resolves when the event came; the stream is closed either way.
    event: ready.finally(() => {
      clearTimeout(timer);
      ac.abort();
    }),
  };
}

const waitFor = async (check, ms = HANG_MS) => {
  const end = Date.now() + ms; // hang deadline: only stops a wait that would never end
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out'); // hang deadline
    await new Promise((r) => setTimeout(r, 50));
  }
};

test('preview serves the rendered doc, and a change to the file sends reload on /events', async () => {
  const file = docFile(heading('First draft'));
  const { url, child, exited } = await start(file);
  const html = await page(url);
  assert.match(html, /<link rel="stylesheet" href="\/paper-surface\.css">/);
  assert.match(html, /<div class="bp-paper-surface"><h2 id="first-draft">First draft<\/h2><\/div>/);
  const { event } = await nextEvent(url, 'reload');
  // An editor that saves by writing a new file and renaming it over the old one.
  fs.writeFileSync(`${file}.tmp`, heading('Second draft'));
  fs.renameSync(`${file}.tmp`, file);
  await event;
  await waitFor(async () => (await page(url)).includes('<h2 id="second-draft">Second draft</h2>'));
  child.kill('SIGINT');
  assert.deepEqual(await exited, { code: 0, signal: null });
});

test('a broken doc shows its reasons, escaped, in explain\'s words, above the last good render', async () => {
  const file = docFile(heading('Good version'));
  const { url, child, exited } = await start(file);
  const rewrite = async (content) => {
    const { event } = await nextEvent(url, 'reload');
    fs.writeFileSync(file, content);
    await event;
    return page(url);
  };
  const badJson = await rewrite('{\n  "blocks": [\n    {"type": nope}\n  ]\n}');
  assert.match(badJson, /bad JSON at line 3, column 14: unexpected &#34;n&#34;/);
  assert.match(badJson, /<h2 id="good-version">Good version<\/h2>/);
  const invalid = await rewrite(JSON.stringify({ blocks: [{ type: '<script>alert(1)</script>' }] }));
  assert.match(invalid, /unknown_block_type at \/blocks\/0\/type, in the &#60;script&#62;alert\(1\)&#60;\/script&#62; block at \/blocks\/0/);
  assert.match(invalid, /Refused when a block&#39;s type is not in the schema&#39;s type enum\./);
  assert.doesNotMatch(invalid, /<script>alert/);
  assert.match(invalid, /<h2 id="good-version">Good version<\/h2>/);
  child.kill('SIGINT');
  assert.equal((await exited).code, 0);
});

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

test('only the page, its stylesheet and the event stream are served, on 127.0.0.1 alone', async () => {
  const file = docFile(heading('Fenced'));
  fs.writeFileSync(path.join(tmp, 'secret.txt'), 'secret');
  const { url, child, exited } = await start(file);
  const css = await fetch(new URL('/paper-surface.css', url));
  assert.deepEqual([css.status, css.headers.get('content-type'), (await css.text()).includes('.bp-paper-surface')], [200, 'text/css; charset=utf-8', true]);
  const targets = ['/../', '/..%2f', '/%2e%2e/', '/./', '//', '/secret.txt', '/../secret.txt', `/${path.basename(file)}`, '/index.html', '/paper-surface.css/..', '/events/', '/?x=1', 'http://127.0.0.1/'];
  for (const target of targets) assert.equal(await raw(url, { target }), 404, target);
  assert.equal(await raw(url, { method: 'POST', target: '/' }), 404);
  assert.equal(await raw(url, { target: '/', host: 'evil.example' }), 404, 'a foreign Host header');
  assert.equal(await raw(url, { target: '/' }), 200);
  // Bound to the IPv4 loopback alone: the same port on any other address refuses.
  const { port } = new URL(url);
  const others = ['::1', ...Object.values(os.networkInterfaces()).flat().filter((i) => !i.internal && i.family === 'IPv4').map((i) => i.address)];
  for (const host of others) {
    const refused = await new Promise((resolve) => {
      const req = http.get({ host, port, path: '/', timeout: 1000 }, (res) => (res.resume(), resolve(false)));
      req.on('error', () => resolve(true));
      req.on('timeout', () => (req.destroy(), resolve(true)));
    });
    assert.ok(refused, `${host}:${port} answered`);
  }
  child.kill('SIGINT');
  assert.equal((await exited).code, 0);
});

test('Ctrl-C closes the open event stream and the watcher, and the process exits by itself', async () => {
  const { url, child, exited } = await start(docFile(heading('Bye')));
  const res = await fetch(new URL('/events', url));
  const ended = res.text();
  child.kill('SIGINT');
  assert.deepEqual(await exited, { code: 0, signal: null });
  assert.match(await ended, /event: hello\n/);
});

test('preview refuses stdin, a missing file and a bad port, and says what to build without the renderer', async () => {
  // `blocked` specifiers fail to resolve, as when a package is not installed or not built.
  const run = (args, blocked = []) =>
    new Promise((resolve) => {
      const hooks = `export async function resolve(s, c, next) { if (${JSON.stringify(blocked)}.includes(s)) { const e = new Error('not found: ' + s); e.code = 'ERR_MODULE_NOT_FOUND'; throw e; } return next(s, c); }`;
      const register = `import { register } from 'node:module'; register(${JSON.stringify(`data:text/javascript,${encodeURIComponent(hooks)}`)});`;
      const child = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(register)}`, bin, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
      let err = '';
      child.stderr.on('data', (d) => (err += d));
      child.on('exit', (code) => resolve({ code, err }));
    });
  for (const args of [['preview'], ['preview', '-'], ['preview', path.join(tmp, 'missing.json')], ['preview', docFile('[]'), '--port', 'x']]) {
    assert.equal((await run(args)).code, 2, args.join(' '));
  }
  const unbuilt = await run(['preview', docFile('[]'), '--port', '0'], ['@portable-doc/react']);
  assert.deepEqual([unbuilt.code, /^portable-doc preview: html needs .*run "npm run react:build"/.test(unbuilt.err)], [2, true], unbuilt.err);
});

// In process, with a stand-in doc and renderer: enough to reach the server and the watcher.
const fakes = { load: async (file) => ({ name: file, doc: { blocks: [] } }), renderHtml: async () => ({ html: '<p>Rendered.</p>' }), io: { stdout() {}, stderr() {} } };

test('a watcher error shows a notice on the page, does not say the version is hidden, and the server stays up', async () => {
  const watcher = Object.assign(new EventEmitter(), { close() {} });
  const file = docFile(heading('Watched'));
  const session = await startPreview({ ...fakes, file, port: 0, watch: () => watcher });
  try {
    const { event } = await nextEvent(session.url, 'reload');
    watcher.emit('error', Object.assign(new Error('EPERM: operation not permitted, watch'), { code: 'EPERM' }));
    await event;
    const html = await page(session.url);
    assert.doesNotMatch(html, /so this version is not shown/);
    // The notice names the file as given, folder included, like the doc's problems do.
    assert.ok(html.includes(`<p class="pd-watch" role="alert">${file}: changes are no longer watched (not permitted); restart preview`), 'the notice starts with the path as given, the error in plain words');
    assert.doesNotMatch(html, /EPERM/);
    assert.match(html, /<p>Rendered\.<\/p>/, 'the last render stays');
  } finally {
    await session.close();
  }
});

test("a watcher error keeps the doc's own problems on the page, unchanged", async () => {
  const watcher = Object.assign(new EventEmitter(), { close() {} });
  const load = async (file) => ({ name: file, failure: { kind: 'parse', message: 'not valid JSON' } });
  const file = docFile(heading('Broken'));
  const session = await startPreview({ ...fakes, load, file, port: 0, watch: () => watcher });
  try {
    const before = await page(session.url);
    const { event } = await nextEvent(session.url, 'reload');
    watcher.emit('error', new Error('gone'));
    await event;
    const html = await page(session.url);
    const section = (h) => h.match(/<section class="pd-problems"[\s\S]*?<\/section>/)?.[0];
    assert.equal(section(html), section(before), 'the problems section is unchanged');
    assert.match(html, /1 problem, so this version is not shown/);
    assert.match(html, /not valid JSON/);
    assert.match(html, /<p class="pd-watch" role="alert">[^<]*changes are no longer watched \(gone\)/);
  } finally {
    await session.close();
  }
});

test('past MAX_ERRORS the heading counts every error and the list ends with how many were not listed', async () => {
  const load = async (file) => ({ name: file, doc: { blocks: Array(1003).fill(5) } });
  const session = await startPreview({ ...fakes, load, file: docFile(heading('Many')), port: 0, watch: () => Object.assign(new EventEmitter(), { close() {} }) });
  try {
    const html = await page(session.url);
    assert.match(html, /<h2>1003 problems, so this version is not shown<\/h2>/);
    const items = html.match(/<ol>[\s\S]*?<\/ol>/)[0].match(/<li>/g);
    assert.equal(items.length, 1001);
    assert.match(html, /<li><p>3 more errors, not listed<\/p><\/li><\/ol>/);
  } finally {
    await session.close();
  }
});

test('a renderer that throws is named by the path as given, as read and JSON problems are', async () => {
  const file = docFile(heading('Throws'));
  const renderHtml = async () => {
    throw new Error('boom');
  };
  const session = await startPreview({ ...fakes, renderHtml, file, port: 0, watch: () => Object.assign(new EventEmitter(), { close() {} }) });
  try {
    const html = await page(session.url);
    assert.ok(html.includes(`<p>${file}: the renderer failed: boom</p>`), html);
  } finally {
    await session.close();
  }
});

test('a refresh whose renderer stops loading names the file as given, as other problems do', async () => {
  const file = docFile(heading('Unbuilt'));
  const missing = 'html needs @portable-doc/react built; run "npm run react:build" in the repo';
  let calls = 0;
  const renderHtml = async () => (calls++ ? { missing } : { html: '<p>Rendered.</p>' });
  let changed;
  const watch = (_folder, onChange) => ((changed = onChange), Object.assign(new EventEmitter(), { close() {} }));
  const session = await startPreview({ ...fakes, renderHtml, file, port: 0, watch });
  try {
    const { event } = await nextEvent(session.url, 'reload');
    changed('change', path.basename(file));
    await event;
    const html = await page(session.url);
    assert.ok(html.includes(`<p>${file}: html needs @portable-doc/react built;`), html);
  } finally {
    await session.close();
  }
});

test("the page's CSP forbids framing it: frame-ancestors 'none'", async () => {
  const session = await startPreview({ ...fakes, file: docFile(heading('Framed')), port: 0 });
  try {
    const csp = (await fetch(session.url)).headers.get('content-security-policy');
    assert.match(csp, /(^|; )frame-ancestors 'none'(;|$)/);
  } finally {
    await session.close();
  }
});

test('when the default port and the fallback both fail, the message names the default port, not undefined', async () => {
  let err = '';
  const io = { stdout() {}, stderr: (t) => void (err += t) };
  const start = async () => {
    throw Object.assign(new Error('listen EACCES: permission denied'), { code: 'EACCES' });
  };
  const code = await preview([docFile(heading('Busy'))], {}, io, { ...fakes, UsageError: Error, start });
  assert.equal(code, 2);
  assert.equal(err, 'portable-doc preview: cannot listen on 127.0.0.1:4317 or on any free port: permission denied\n');
});

test('a busy --port says the port is in use in plain words, not the engine code', async () => {
  let err = '';
  const io = { stdout() {}, stderr: (t) => void (err += t) };
  const start = async () => {
    throw Object.assign(new Error('listen EADDRINUSE: address already in use 127.0.0.1:5000'), { code: 'EADDRINUSE' });
  };
  const code = await preview([docFile(heading('Busy'))], { port: '5000' }, io, { ...fakes, UsageError: Error, start });
  assert.equal(code, 2);
  assert.equal(err, 'portable-doc preview: cannot listen on 127.0.0.1:5000: the port is in use\n');
  assert.doesNotMatch(err, /EADDRINUSE/);
});

test('a watch that throws is reported as a watch failure naming the folder, not as a port problem', async () => {
  let err = '';
  const io = { stdout() {}, stderr: (t) => void (err += t) };
  const file = docFile(heading('Unwatched'));
  const watch = () => {
    throw Object.assign(new Error('ENOSPC: System limit for number of file watchers reached'), { code: 'ENOSPC' });
  };
  const start = (args) => startPreview({ ...args, port: 0, watch });
  const code = await preview([file], {}, io, { ...fakes, UsageError: Error, start });
  assert.equal(code, 2);
  assert.equal(err, `portable-doc preview: cannot watch ${path.dirname(path.resolve(file))} for changes: ENOSPC: System limit for number of file watchers reached\n`);
});

/** GET /events on a raw request; resolves once `hello` is in, to { res, text(), outcome }. */
function openStream(url) {
  return new Promise((resolve, reject) => {
    http.get(new URL('/events', url), (res) => {
      let text = '';
      const outcome = new Promise((done) => {
        res.on('end', () => done('end'));
        res.on('aborted', () => done('aborted'));
        res.on('error', (error) => done(`error ${error.code}`));
        res.on('close', () => setImmediate(() => done('closed without an end')));
      });
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        if (!text) resolve({ res, text: () => text, outcome });
        text += chunk;
      });
    }).on('error', reject);
  });
}

// Each watcher error sends one reload to every open stream. Send them in batches, letting
// the server write and any reading client read between batches, until exactly one stream (the
// paused one) still has writes held back: its socket buffers are full, at whatever size this
// system gives them. Then send as many again, so its end waits behind data not yet sent.
const turn = () => new Promise((resolve) => setImmediate(resolve));
async function overfill(session, watcher) {
  let sent = 0;
  const emit = (n) => {
    for (let i = 0; i < n; i++) watcher.emit('error', new Error('gone'));
    sent += n;
  };
  const settle = async () => {
    for (let i = 0; i < 100_000 && session.waiting() > 1; i++) await turn(); // hang bound
    await turn();
  };
  while (session.waiting() !== 1) {
    if (sent >= 5_000_000) assert.fail(`the socket buffers did not fill in ${sent} events`);
    emit(1000);
    await settle();
  }
  emit(sent);
  await settle();
  assert.equal(session.waiting(), 1, 'the paused stream still has writes held back');
  return sent;
}

test('stopping the server ends each open /events stream cleanly, even one far behind on reading: it gets every event, then the end', async () => {
  const watcher = Object.assign(new EventEmitter(), { close() {} });
  const session = await startPreview({ ...fakes, file: docFile(heading('Stops')), port: 0, watch: () => watcher });
  const reading = await openStream(session.url);
  const behind = await openStream(session.url);
  behind.res.pause();
  const events = await overfill(session, watcher);
  // The grace is a hang deadline here: the paused stream drains as fast as the machine allows.
  const closed = session.close({ graceMs: HANG_MS });
  behind.res.resume();
  await closed;
  for (const stream of [reading, behind]) {
    assert.equal(await stream.outcome, 'end');
    assert.equal(stream.text().split('event: reload\n').length - 1, events);
  }
});

/**
 * A paused stream with its buffers full, then close() under mocked timers: the grace runs out
 * when the test says, not when the machine gets round to it. Resolves to the stream's outcome.
 */
async function stopStuck(t, name, close, graceMs) {
  const watcher = Object.assign(new EventEmitter(), { close() {} });
  const session = await startPreview({ ...fakes, file: docFile(heading(name)), port: 0, watch: () => watcher });
  const stuck = await openStream(session.url);
  stuck.res.pause();
  await overfill(session, watcher);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let closed = false;
  const closing = close(session).then(() => (closed = true));
  t.mock.timers.tick(graceMs - 1);
  await turn();
  assert.equal(closed, false, 'close() still waits on the stream that never reads');
  t.mock.timers.tick(1);
  await closing;
  stuck.res.resume();
  return stuck.outcome;
}

test('a client that never reads cannot hold the stop: close() cuts it once the grace it was given is up', async (t) => {
  assert.equal(await stopStuck(t, 'Stuck', (session) => session.close({ graceMs: 20 }), 20), 'aborted');
});

test(`by default, close() cuts a client that never reads once CLOSE_GRACE_MS (${CLOSE_GRACE_MS} ms) is up`, async (t) => {
  assert.equal(await stopStuck(t, 'Stuck by default', (session) => session.close(), CLOSE_GRACE_MS), 'aborted');
});

/** openStream, plus the server's own side of it: the response the server writes the stream to. */
async function openServed(url) {
  const writeHead = http.ServerResponse.prototype.writeHead;
  let served;
  http.ServerResponse.prototype.writeHead = function (...args) {
    served = this;
    return writeHead.apply(this, args);
  };
  try {
    return { ...(await openStream(url)), served };
  } finally {
    http.ServerResponse.prototype.writeHead = writeHead;
  }
}

// A stream can be gone, its finish and close already sent, while the server still counts it
// open: its response closes before its request does. A stop in between must not wait on it.
for (const gone of ['ended', 'destroyed']) {
  test(`a stream already ${gone} does not hold close() for the grace; an open one still gets its end`, async (t) => {
    const watcher = Object.assign(new EventEmitter(), { close() {} });
    const session = await startPreview({ ...fakes, file: docFile(heading(`Gone ${gone}`)), port: 0, watch: () => watcher });
    const old = await openServed(session.url);
    const open = await openStream(session.url);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let closed = false;
    // Wrapped, so waiting for the stop to start does not also wait for it to finish.
    const { closing } = await new Promise((resolve) => {
      old.served.once('close', () => resolve({ closing: session.close().then(() => (closed = true)) }));
      if (gone === 'ended') old.served.end();
      else old.served.destroy();
    });
    // No timer is ticked, so the grace never runs out: only the open stream's end can let close() finish.
    for (let i = 0; i < 10_000 && !closed; i++) await turn(); // hang bound
    const held = !closed;
    if (held) t.mock.timers.tick(CLOSE_GRACE_MS); // let the stop finish either way
    await closing;
    assert.equal(held, false, `close() waited on the ${gone} stream`);
    assert.equal(await open.outcome, 'end');
  });
}

test('the command takes its grace from PORTABLE_DOC_CLOSE_GRACE_MS: unset or empty is the default, a whole number up to the longest timer is used, anything else is refused', () => {
  const grace = (value) => closeGraceMs(value === undefined ? {} : { PORTABLE_DOC_CLOSE_GRACE_MS: value });
  for (const [value, ms] of [[undefined, CLOSE_GRACE_MS], ['', CLOSE_GRACE_MS], ['0', 0], ['20', 20], ['30000', 30_000], ['2147483647', MAX_GRACE_MS]]) assert.equal(grace(value), ms, String(value));
  for (const value of [' 20', '20 ', 'abc', '-5', '1.5', '1e3', '0x10', '2147483648', '99999999999999999999']) {
    assert.throws(() => grace(value), { message: `PORTABLE_DOC_CLOSE_GRACE_MS must be a whole number of milliseconds from 0 to 2147483647, not "${value}"` }, value);
  }
});

test('preview refuses a bad PORTABLE_DOC_CLOSE_GRACE_MS before it serves anything, and says why', async () => {
  const child = spawn(process.execPath, [bin, 'preview', docFile(heading('Bad grace')), '--port', '0'], { env: { ...process.env, PORTABLE_DOC_CLOSE_GRACE_MS: '-5' } });
  let out = '';
  let err = '';
  // A preview that serves instead prints its URL: stop it there, so the test fails, not hangs.
  child.stdout.on('data', (d) => ((out += d), child.kill('SIGKILL')));
  child.stderr.on('data', (d) => (err += d));
  const code = await new Promise((resolve) => child.on('exit', resolve));
  assert.deepEqual({ code, out, err }, { code: 2, out: '', err: 'portable-doc preview: PORTABLE_DOC_CLOSE_GRACE_MS must be a whole number of milliseconds from 0 to 2147483647, not "-5"\n' });
});

test('preview stops its session with the grace PORTABLE_DOC_CLOSE_GRACE_MS sets', async (t) => {
  const was = process.env.PORTABLE_DOC_CLOSE_GRACE_MS;
  t.after(() => (was === undefined ? delete process.env.PORTABLE_DOC_CLOSE_GRACE_MS : (process.env.PORTABLE_DOC_CLOSE_GRACE_MS = was)));
  process.env.PORTABLE_DOC_CLOSE_GRACE_MS = '1234';
  const closes = [];
  const start = async () => ({ url: 'http://127.0.0.1:1/', close: async (options) => void closes.push(options) });
  const before = new Set(process.listeners('SIGTERM'));
  let serving;
  const served = new Promise((resolve) => (serving = resolve));
  const io = { stdout: () => serving(), stderr() {} };
  const done = preview([docFile(heading('Grace'))], {}, io, { ...fakes, UsageError: Error, start });
  await served;
  await turn(); // preview listens for the signal right after it prints the URL
  // Call preview's own SIGTERM handler, not every handler in this process.
  process.listeners('SIGTERM').find((listener) => !before.has(listener))();
  assert.equal(await done, 0);
  assert.deepEqual(closes, [{ graceMs: 1234 }]);
});

test('a folder preview gives each doc its title, link counts and an orphan badge, and each doc page its backlinks, following a save', async () => {
  const folder = fs.mkdtempSync(path.join(tmp, 'links-'));
  const para = (content) => ({ type: 'paragraph', content });
  const write = (name, doc) => fs.writeFileSync(path.join(folder, name), JSON.stringify(doc));
  const link = para([{ type: 'link', href: './guide.json', children: [{ type: 'text', value: 'the <guide>' }] }]);
  write('home.json', { title: 'Home & <away>', blocks: [{ type: 'heading', level: 1, text: 'Start here' }, link] });
  write('guide.json', { title: 'Guide', blocks: [para([{ type: 'wikilink', target: 'Tide tables', children: [] }])] });
  write('tides.json', { title: 'Tide tables', blocks: [para([{ type: 'text', value: 'Low at noon.' }])] });
  const renderHtml = async () => ({ html: '<p>Rendered.</p>' });
  const session = await startPreview({ file: folder, port: 0, load: loadFile, renderHtml, io: { stdout() {}, stderr() {} } });
  const page = async (at) => (await fetch(new URL(at, session.url))).text();
  try {
    const index = await page('/');
    assert.match(index, /home\.json<\/a> <span>[^<]*<\/span> <span class="pd-title">Home &#38; &#60;away&#62;<\/span> <span class="pd-links">1 out, 0 in<\/span> <span class="pd-orphan">orphan<\/span><\/li>/);
    assert.match(index, /guide\.json<\/a> <span>[^<]*<\/span> <span class="pd-title">Guide<\/span> <span class="pd-links">1 out, 1 in<\/span><\/li>/);
    assert.match(index, /tides\.json<\/a> <span>[^<]*<\/span> <span class="pd-title">Tide tables<\/span> <span class="pd-links">0 out, 1 in<\/span><\/li>/);
    assert.equal(index.match(/class="pd-orphan"/g).length, 1);

    const guide = await page('/doc/guide.json');
    assert.match(guide, /<h2>Linked from<\/h2>\n<ul><li><a href="\/doc\/home\.json#start-here">Home &#38; &#60;away&#62;<\/a> <span>the &#60;guide&#62;<\/span><\/li><\/ul>/);
    assert.equal((await fetch(new URL('/doc/home.json', session.url))).status, 200, 'the backlink address serves the linking doc');
    assert.match(await page('/doc/home.json'), /No other doc in this folder links here\./);

    // A save that drops the link: guide loses its backlink and becomes the second orphan.
    write('home.json', { title: 'Home & <away>', blocks: [{ type: 'heading', level: 1, text: 'Start here' }] });
    const end = Date.now() + HANG_MS; // hang deadline: only stops a wait that would never end
    while (!(await page('/')).includes('Guide</span> <span class="pd-links">1 out, 0 in</span> <span class="pd-orphan">orphan</span>')) {
      if (Date.now() > end) throw new Error('timed out'); // hang deadline
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.match(await page('/doc/guide.json'), /No other doc in this folder links here\./);
  } finally {
    await session.close();
  }
});

// A watch that never reports: what a starved fseventsd looked like on a busy Mac, its events held past two minutes.
const silentWatch = () => Object.assign(new EventEmitter(), { close() {} });

test('a save the watch never reports still reaches the page: preview looks at the file itself and sends reload', async () => {
  const file = docFile(heading('Unreported'));
  const renderHtml = async (doc) => ({ html: `<p>${doc.blocks[0].text}</p>` });
  const session = await startPreview({ ...fakes, load: loadFile, renderHtml, file, port: 0, watch: silentWatch });
  try {
    assert.match(await page(session.url), /<p>Unreported<\/p>/);
    const { event } = await nextEvent(session.url, 'reload');
    // Saved by renaming a new file over the old one, as the watched test above does.
    fs.writeFileSync(`${file}.tmp`, heading('Found anyway'));
    fs.renameSync(`${file}.tmp`, file);
    await event;
    await waitFor(async () => (await page(session.url)).includes('<p>Found anyway</p>'));
  } finally {
    await session.close();
  }
});

test('with the poll off, the watch alone carries a save: the file name it reports refreshes the page', async () => {
  let report;
  const watch = (_folder, listener) => ((report = listener), silentWatch());
  const file = docFile(heading('Watched only'));
  const renderHtml = async (doc) => ({ html: `<p>${doc.blocks[0].text}</p>` });
  const session = await startPreview({ ...fakes, load: loadFile, renderHtml, file, port: 0, watch, pollMs: Infinity });
  try {
    const { event } = await nextEvent(session.url, 'reload');
    fs.writeFileSync(file, heading('Seen by the watch'));
    report('rename', Buffer.from(path.basename(file)));
    await event;
    await waitFor(async () => (await page(session.url)).includes('<p>Seen by the watch</p>'));
  } finally {
    await session.close();
  }
});

test('a poll faster than the debounce (pollMs: 50) does not livelock: a save still refreshes and sends reload', async () => {
  const file = docFile(heading('Before fast poll'));
  const renderHtml = async (doc) => ({ html: `<p>${doc.blocks[0].text}</p>` });
  const session = await startPreview({ ...fakes, load: loadFile, renderHtml, file, port: 0, watch: silentWatch, pollMs: 50 });
  try {
    const { event } = await nextEvent(session.url, 'reload');
    fs.writeFileSync(`${file}.tmp`, heading('After fast poll'));
    fs.renameSync(`${file}.tmp`, file);
    await event;
    await waitFor(async () => (await page(session.url)).includes('<p>After fast poll</p>'));
  } finally {
    await session.close();
  }
});

test('a listen EADDRINUSE cancels a pending debounce timer cleanly, so no refresh runs after startPreview rejects', async (t) => {
  const blocker = http.createServer();
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  try {
    const file = docFile(heading('Busy port'));
    let loads = 0;
    let watcherClosed = false;
    const load = (at) => (loads++, loadFile(at));
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const watch = (_folder, listener) => {
      // Trigger a debounced refresh before server.listen fails with EADDRINUSE.
      listener('change', path.basename(file));
      return Object.assign(new EventEmitter(), { close() { watcherClosed = true; } });
    };
    await assert.rejects(
      startPreview({ ...fakes, load, file, port: blocker.address().port, watch, pollMs: Infinity }),
      { code: 'EADDRINUSE' },
    );
    assert.equal(watcherClosed, true);
    assert.equal(loads, 1);
    t.mock.timers.tick(1000);
    await turn();
    assert.equal(loads, 1, 'the pending debounce timer was canceled and did not fire after listen failed');
  } finally {
    await new Promise((resolve) => blocker.close(resolve));
  }
});
