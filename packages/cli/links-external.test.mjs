// links --check --external asks each web address once and names the dead ones with their status.
// Every address is on a local server at 127.0.0.1, so the tests need no network. Loopback is not a public
// address, so these tests let it through with LOCAL; the default refuses it (the last tests).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { main } from './index.js';
import { ask, externalLinks, isWeb, verdict } from './links-external.js';

const hits = new Map();
let server;
let base;

before(async () => {
  server = http.createServer((req, res) => {
    const key = `${req.method} ${req.url}`;
    hits.set(key, (hits.get(key) ?? 0) + 1);
    if (req.url === '/slow') return; // never answers
    if (req.url === '/moved') return void res.writeHead(301, { location: '/ok' }).end();
    if (req.url === '/loop') return void res.writeHead(302, { location: '/loop' }).end();
    if (req.url === '/no-head') return void res.writeHead(req.method === 'HEAD' ? 405 : 200).end();
    if (req.url === '/busy') return void res.writeHead(429).end();
    if (req.url === '/ok') return void res.writeHead(200, { 'content-type': 'text/html' }).end('<p>ok</p>');
    // Answers that say gzip and carry no body, as S3 and CDNs give a HEAD of a gzipped object.
    if (req.url === '/gz-head') return void res.writeHead(200, { 'content-encoding': 'gzip' }).end();
    if (req.url === '/gz-204') return void res.writeHead(req.method === 'HEAD' ? 405 : 204, { 'content-encoding': 'gzip' }).end();
    if (req.url === '/gz-moved') return void res.writeHead(req.method === 'HEAD' ? 405 : 302, { 'content-encoding': 'gzip', location: '/ok' }).end();
    if (req.url === '/gz-cut') return void res.writeHead(req.method === 'HEAD' ? 405 : 200, { 'content-encoding': 'gzip' }).end(Buffer.from([0x1f, 0x8b, 0x08]));
    if (req.url === '/br-head') return void res.writeHead(200, { 'content-encoding': 'br' }).end();
    res.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

const count = (method, url) => hits.get(`${method} ${url}`) ?? 0;
// Lets the test server's loopback address through; the default refusal turns it away.
const LOCAL = { refusal: () => null };

test('a 404 and a timeout are dead, a 301 to a 200 is fine, a refused HEAD is asked again with GET', async () => {
  assert.equal(await ask(`${base}/gone`, LOCAL), 404);
  assert.equal(await ask(`${base}/slow`, { ...LOCAL, timeout: 0.3 }), 'timeout');
  assert.equal(await ask(`${base}/moved`, LOCAL), 200);
  assert.equal(await ask(`${base}/no-head`, LOCAL), 200);
  assert.equal(count('GET', '/no-head'), 1);
  assert.equal(await ask(`${base}/loop`, LOCAL), 'redirects');
  assert.equal(count('HEAD', '/loop'), 6, 'the first ask and 5 redirects');
  assert.equal(verdict(404), 'dead');
  assert.equal(verdict('timeout'), 'dead');
  assert.equal(verdict(200), 'ok');
  assert.equal(verdict(429), 'warning');
  assert.equal(verdict(403), 'warning');
});

test('a host that does not resolve is dns, from the fetch passed in', async () => {
  const fetch = async () => {
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
  };
  assert.equal(await ask('https://nowhere.invalid/page', { fetch }), 'dns');
  assert.equal(await ask('https://exa mple.com/'), 'invalid');
  assert.equal(isWeb('https://example.com'), true);
  assert.equal(isWeb('mailto:a@example.com'), false);
  assert.equal(isWeb('//example.com'), false);
});

test('each address is asked once, however many places use it; each place is named', async () => {
  const places = [
    { file: 'a.json', href: `${base}/once-gone`, path: '/blocks/0' },
    { file: 'a.json', href: `${base}/once-gone#part`, path: '/blocks/1' },
    { file: 'b.json', href: `${base}/once-gone`, path: '/blocks/3' },
    { file: 'b.json', href: `${base}/busy`, path: '/blocks/4' },
    { file: 'b.json', href: './local.json', path: '/blocks/5' },
  ];
  const out = await externalLinks(places, LOCAL);
  assert.equal(count('HEAD', '/once-gone'), 1);
  assert.equal(count('GET', '/once-gone'), 0);
  assert.equal(out.asked, 2);
  assert.deepEqual(out.dead, [
    { file: 'a.json', href: `${base}/once-gone`, path: '/blocks/0', status: 404 },
    { file: 'a.json', href: `${base}/once-gone#part`, path: '/blocks/1', status: 404 },
    { file: 'b.json', href: `${base}/once-gone`, path: '/blocks/3', status: 404 },
  ]);
  assert.deepEqual(out.warnings, [{ file: 'b.json', href: `${base}/busy`, path: '/blocks/4', status: 429 }]);
});

async function call(args, local = true) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, ...(local ? { addressRefusal: LOCAL.refusal } : {}) };
  r.status = await main(args, io);
  return r;
}

const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });

test('links --check --external prints one line per place using a dead address and exits 1; --json adds rows', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-external-'));
  const file = path.join(dir, 'notes.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [linked(`${base}/ok`), linked(`${base}/cli-gone`), linked(`${base}/busy`), linked('mailto:a@example.com')] }));
  const r = await call(['links', '--check', '--external', file]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(
    r.stdout,
    `${file}: dead ${base}/cli-gone at /blocks/1 (404)\n${file}: warning ${base}/busy at /blocks/2 (429)\n` +
      '0 relative or #name links checked, 0 missing; 1 other link skipped (URLs, /paths, mailto:, tel:, data:)\n' +
      '3 web addresses asked for 3 links, 1 dead, 1 warning\n',
  );
  const j = await call(['links', '--check', '--external', '--timeout', '5', '--json', file]);
  assert.equal(j.status, 1, j.stderr);
  assert.deepEqual(JSON.parse(j.stdout), {
    missing: [{ file, href: `${base}/cli-gone`, path: '/blocks/1', status: 404, near: null }],
    checked: 0,
    skipped: 1,
    warnings: [{ file, href: `${base}/busy`, path: '/blocks/2', status: 429 }],
    asked: 3,
  });
  assert.equal((await call(['links', '--external', file])).status, 2);
  assert.equal((await call(['links', '--check', '--timeout', '5', file])).status, 2);
  assert.equal((await call(['links', '--check', '--external', '--timeout', '0', file])).status, 2);
  fs.rmSync(dir, { recursive: true });
});

// A doc's link to an address that is not public is never asked: not by its spelling, not after a redirect,
// not when its host resolves to one. Nothing here reaches the test server or the web.
const SPELLINGS = ['http://127.1/', 'http://0x7f.1/', 'http://2130706433/', 'http://0177.0.0.1/', 'http://[::ffff:7f00:1]/', 'http://[::ffff:127.0.0.1]/', 'http://[::1]/', 'http://localhost./', 'http://LOCALHOST../a', 'http://a.localhost/', 'http://169.254.169.254/latest/meta-data/', 'http://10.0.0.5/', 'http://192.168.1.1/', 'http://[fe80::1]/', 'http://0.0.0.0/', 'http://100.64.0.1/'];

test('an address that is not public, in any spelling, is refused and never fetched', async () => {
  const asked = [];
  const fetch = async (url) => (asked.push(url), new Response(null, { status: 200 }));
  for (const href of SPELLINGS) assert.equal(await ask(href, { fetch }), 'refused', href);
  assert.deepEqual(asked, []);
  assert.equal(verdict('refused'), 'warning');
});

test('a redirect to an address that is not public is refused before it is fetched', async () => {
  const asked = [];
  for (const to of ['http://127.1/admin', 'http://[::ffff:7f00:1]/', 'http://localhost./', '//169.254.169.254/latest', 'file:///etc/passwd']) {
    const fetch = async (url) => (asked.push(url), new Response(null, { status: 302, headers: { location: to } }));
    assert.equal(await ask('https://example.com/start', { fetch }), 'refused', to);
  }
  assert.ok(asked.every((u) => u === 'https://example.com/start'), asked.join(' '));
});

test('a host that resolves to an address that is not public is refused, and no connection is made', async () => {
  const lookups = [];
  const lookup = (host, options, done) => (lookups.push(host), done(null, [{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }]));
  const before = hits.size;
  assert.equal(await ask('http://rebind.example/page', { lookup }), 'refused');
  assert.deepEqual(lookups, ['rebind.example']);
  assert.equal(hits.size, before);
});

test('links --check --external prints a refused link as a warning, asks nothing and passes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-external-refused-'));
  const file = path.join(dir, 'notes.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [linked(`${base}/ok`), linked('http://0x7f.1/')] }));
  const before = count('HEAD', '/ok');
  const r = await call(['links', '--check', '--external', file], false);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`warning ${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/ok at /blocks/0 \\(refused\\)`));
  assert.match(r.stdout, /warning http:\/\/0x7f\.1\/ at \/blocks\/1 \(refused\)/);
  assert.equal(count('HEAD', '/ok'), before, 'the loopback test server was never asked');
  fs.rmSync(dir, { recursive: true });
});

test('an answer that says gzip or br and has no body, or a cut-off one, is read without failing the process', async () => {
  const failures = [];
  const onError = (e) => failures.push(e);
  process.on('uncaughtException', onError);
  try {
    assert.equal(await ask(`${base}/gz-head`, LOCAL), 200);
    assert.equal(await ask(`${base}/br-head`, LOCAL), 200);
    assert.equal(await ask(`${base}/gz-204`, LOCAL), 204);
    assert.equal(await ask(`${base}/gz-moved`, LOCAL), 200);
    assert.equal(await ask(`${base}/gz-cut`, LOCAL), 200);
    await new Promise((done) => setTimeout(done, 50)); // a decoder error would surface on a later tick
  } finally {
    process.off('uncaughtException', onError);
  }
  assert.deepEqual(failures, []);
});
