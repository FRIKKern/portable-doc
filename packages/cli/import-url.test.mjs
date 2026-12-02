// SPDX-License-Identifier: Apache-2.0
// import <https address> -o doc.json fetches the Markdown and makes its relative links and images full
// addresses under the page, meta.source the address. The fetch is a fake: no network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { addresses } from './link-list.js';
import { dotRelative, fetchText, rawUrl } from './import-url.js';
import { addressRefusal, hostRefusal, pinnedFetch } from './public-address.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-url-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const README = '# Repo\n\nSee [setup](./docs/a.md) and [home](https://example.com/).\n\n![logo](images/x.png)\n';

/** A fake fetch serving `pages` ({ url: Response maker }), each address asked recorded in `asked`. */
function fake(pages) {
  const asked = [];
  const fetch = async (url, init) => {
    asked.push({ url, init });
    const page = pages[url];
    return page ? page() : new Response('no', { status: 404, statusText: 'Not Found' });
  };
  return { fetch, asked };
}
const md = (text, type = 'text/markdown; charset=utf-8') => () => new Response(text, { status: 200, headers: { 'content-type': type } });

async function call(args, fetch) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, fetch };
  r.status = await main(args, io);
  return r;
}
const hrefs = (doc) => addresses(doc.blocks).map((a) => a.href);

test('an address imports as Markdown, its relative link and image full under the page, meta.source set', async () => {
  const { fetch, asked } = fake({ 'https://example.org/repo/README.md': md(README) });
  const out = path.join(tmp, 'r.json');
  const r = await call(['import', 'https://example.org/repo/README.md', '-o', out], fetch);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.meta.source, 'https://example.org/repo/README.md');
  const all = hrefs(doc);
  assert.ok(all.includes('https://example.org/repo/docs/a.md'), all.join(' '));
  assert.ok(all.includes('https://example.org/repo/images/x.png'), all.join(' '));
  assert.ok(all.includes('https://example.com/'), 'a full address stays');
  assert.ok(!all.some((h) => h.startsWith('./') || h.startsWith('images/')), all.join(' '));
  assert.equal(asked[0].init.headers['user-agent'], 'portable-doc');
});

test('a github.com blob address is fetched through its raw form; text/plain is taken', async () => {
  const blob = 'https://github.com/owner/repo/blob/main/README.md';
  const raw = 'https://raw.githubusercontent.com/owner/repo/main/README.md';
  assert.equal(rawUrl(`${blob}#usage`), raw);
  const { fetch, asked } = fake({ [raw]: md(README, 'text/plain; charset=utf-8') });
  const out = path.join(tmp, 'blob.json');
  const r = await call(['import', blob, '-o', out, '--json'], fetch);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(asked.map((a) => a.url), [raw]);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.meta.source, blob);
  assert.equal(JSON.parse(r.stdout).ok, true);
});

test('a redirect is followed', async () => {
  const { fetch } = fake({
    'https://example.org/old.md': () => new Response(null, { status: 301, headers: { location: '/new.md' } }),
    'https://example.org/new.md': md('# New\n'),
  });
  const out = path.join(tmp, 'moved.json');
  const r = await call(['import', 'https://example.org/old.md', '-o', out], fetch);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).blocks[0].type, 'heading');
});

test('a 404 exits 2 naming the status, and writes nothing', async () => {
  const { fetch } = fake({});
  const out = path.join(tmp, 'gone.json');
  const r = await call(['import', 'https://example.org/gone.md', '-o', out], fetch);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /https:\/\/example\.org\/gone\.md: the server answered 404 Not Found/);
  assert.equal(fs.existsSync(out), false);
});

test('an image/png answer is refused, as is an HTML page', async () => {
  const { fetch } = fake({ 'https://example.org/logo.png': md('PNG', 'image/png'), 'https://example.org/page': md('<p>hi</p>', 'text/html') });
  const png = await call(['import', 'https://example.org/logo.png', '-o', path.join(tmp, 'png.json'), '--json'], fetch);
  assert.equal(png.status, 2);
  assert.deepEqual(JSON.parse(png.stdout).error, { kind: 'read', message: 'the server sent image/png, not Markdown text' });
  const html = await call(['import', 'https://example.org/page', '-o', path.join(tmp, 'html.json')], fetch);
  assert.equal(html.status, 2);
  assert.match(html.stderr, /text\/html, not Markdown text/);
});

test('a host that does not resolve exits 2 in plain words', async () => {
  const fetch = async () => {
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
  };
  const r = await call(['import', 'https://nowhere.invalid/a.md', '-o', path.join(tmp, 'dns.json')], fetch);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /the host does not resolve/);
});

test('an address without -o is a usage error', async () => {
  const { fetch, asked } = fake({ 'https://example.org/repo/README.md': md(README) });
  const r = await call(['import', 'https://example.org/repo/README.md'], fetch);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /needs -o/);
  assert.equal(asked.length, 0);
});

test('bare relative addresses are written ./ before the import, code left as written', () => {
  assert.equal(dotRelative('[a](docs/a.md) ![x](images/x.png) [b](https://b.example/) [c](#c)'), '[a](./docs/a.md) ![x](./images/x.png) [b](https://b.example/) [c](#c)');
  assert.equal(dotRelative('[ref]: docs/r.md\n<img src="logo.png">'), '[ref]: ./docs/r.md\n<img src="./logo.png">');
  assert.equal(dotRelative('```\n[a](docs/a.md)\n```\n`[a](b.md)`'), '```\n[a](docs/a.md)\n```\n`[a](b.md)`');
});

// SSRF: a doc, a README or an agent can hand import an address; it fetches public ones only.
test('addressRefusal refuses loopback, private, link-local, CGNAT, multicast, reserved and the like, IPv4 and IPv6, and passes public ones', () => {
  const refused = [
    '127.0.0.1', '127.255.255.254', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '169.254.0.1',
    '0.0.0.0', '0.1.2.3', '100.64.0.1', '100.127.255.255', '192.0.0.8', '192.0.2.1', '198.18.0.1', '198.19.255.255', '198.51.100.7',
    '203.0.113.9', '224.0.0.1', '239.255.255.250', '240.0.0.1', '255.255.255.255',
    '::', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:169.254.169.254', '::ffff:10.0.0.1', '::127.0.0.1', '64:ff9b::7f00:1',
    '64:ff9b::a9fe:a9fe', '2002:7f00:1::', '2002:a9fe:a9fe::1', 'fe80::1', 'febf::1', 'fc00::1', 'fd12:3456::1', 'ff02::1', 'fec0::1',
    '2001::1', '2001:db8::1', '100::1', 'not an address',
  ];
  for (const a of refused) assert.ok(addressRefusal(a), a);
  for (const a of ['8.8.8.8', '1.1.1.1', '93.184.215.14', '172.32.0.1', '100.128.0.1', '169.255.0.1', '2606:4700:4700::1111', '2a00:1450:4001::200e', '::ffff:8.8.8.8', '64:ff9b::808:808', '2002:808:808::1']) {
    assert.equal(addressRefusal(a), null, a);
  }
});

test('hostRefusal reads every spelling URL accepts for a loopback or metadata address, and localhost by name', () => {
  for (const href of [
    'http://127.0.0.1/', 'http://127.1/', 'http://2130706433/', 'http://0177.0.0.1/', 'http://0x7f.1/', 'http://0x7f000001/', 'http://017700000001/',
    'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[0:0:0:0:0:ffff:7f00:1]/', 'http://[fe80::1]/', 'http://[fc00::1]/', 'http://169.254.169.254/latest/meta-data/',
    'http://0.0.0.0/', 'http://0/', 'http://localhost/', 'http://LOCALHOST./', 'http://localhost../', 'http://a.localhost.../', 'http://a.b.localhost:8080/', 'http://100.64.0.1/', 'http://[::]/',
  ]) {
    assert.ok(hostRefusal(new URL(href).hostname), href);
  }
  for (const href of ['https://example.org/', 'https://raw.githubusercontent.com/a/b/main/x.md', 'http://8.8.8.8/', 'http://localhost.example.com/', 'http://[2606:4700:4700::1111]/']) {
    assert.equal(hostRefusal(new URL(href).hostname), null, href);
  }
});

test('an address that is not public, or not http(s), is refused before anything is fetched', async () => {
  for (const href of ['http://127.1/a.md', 'http://2130706433/a.md', 'http://0177.0.0.1/a.md', 'http://0x7f.1/a.md', 'http://[::ffff:127.0.0.1]/a.md', 'http://[::1]:8080/a.md', 'http://169.254.169.254/latest/meta-data/', 'http://localhost:3000/a.md', 'http://docs.localhost/a.md']) {
    const { fetch, asked } = fake({});
    const got = await fetchText(href, { fetch });
    assert.match(got.error ?? '', /is not a public address/, href);
    assert.equal(asked.length, 0, href);
  }
  for (const href of ['file:///etc/passwd', 'data:text/plain,hi', 'ftp://example.org/a.md']) {
    const { fetch, asked } = fake({});
    assert.match((await fetchText(href, { fetch })).error ?? '', /addresses are not fetched, only http and https/, href);
    assert.equal(asked.length, 0, href);
  }
  const { fetch } = fake({});
  const r = await call(['import', 'http://169.254.169.254/latest/meta-data/', '-o', path.join(tmp, 'meta.json')], fetch);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /169\.254\.169\.254 is not a public address \(169\.254\.0\.0\/16, link-local/);
});

test('every redirect is checked: one to a private address, localhost or another scheme is refused, not fetched', async () => {
  for (const to of ['http://169.254.169.254/latest/meta-data/', 'http://[::1]/', 'http://localhost/', 'http://0x7f.1/', 'file:///etc/passwd', 'data:text/plain,hi']) {
    const { fetch, asked } = fake({ 'https://example.org/old.md': () => new Response(null, { status: 302, headers: { location: to } }) });
    const got = await fetchText('https://example.org/old.md', { fetch });
    assert.match(got.error ?? '', /^redirected to .*, but /, to);
    assert.deepEqual(asked.map((a) => a.url), ['https://example.org/old.md'], to);
  }
});

/** A dns.lookup stand-in giving `answers` for any host, counting its calls. */
function stubLookup(...answers) {
  const calls = [];
  const lookup = (host, options, done) => {
    calls.push(host);
    queueMicrotask(() => done(null, answers.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))));
  };
  return { lookup, calls };
}

test('the default fetch refuses a host that resolves to any address that is not public, and connects to nothing', async () => {
  for (const answers of [['10.0.0.5'], ['93.184.215.14', '127.0.0.1'], ['::1'], ['::ffff:169.254.169.254'], ['fd00::1']]) {
    const { lookup, calls } = stubLookup(...answers);
    const got = await fetchText('http://docs.example/a.md', { fetch: pinnedFetch({ lookup }) });
    assert.match(got.error ?? '', /^docs\.example resolves to .*, which is not a public address \(.*\); import fetches only public web addresses$/, answers.join(' '));
    assert.deepEqual(calls, ['docs.example']);
  }
});

test('the default fetch connects only to the addresses its one lookup checked (no DNS rebinding), each redirect looked up again', async () => {
  const hosts = [];
  let port;
  const server = http.createServer((req, res) => {
    hosts.push(req.headers.host);
    if (req.url === '/old.md') return res.writeHead(301, { location: `http://other.example:${port}/new.md` }).end();
    res.writeHead(200, { 'content-type': 'text/markdown' }).end('# Pinned\n');
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  port = server.address().port;
  try {
    // A lookup that answers loopback; this test's refusal lets loopback through, so the request reaches the server only by the address the lookup gave.
    const { lookup, calls } = stubLookup('127.0.0.1');
    const fetch = pinnedFetch({ lookup, refusal: () => null });
    const got = await fetchText(`http://docs.example:${port}/old.md`, { fetch });
    assert.deepEqual(got, { text: '# Pinned\n' });
    assert.deepEqual(hosts, [`docs.example:${port}`, `other.example:${port}`]);
    assert.deepEqual(calls, ['docs.example', 'other.example'], 'one lookup per connection, and the connection used its answer');
    // With the real refusal, the same lookup is refused and the server is never reached.
    const refused = await fetchText(`http://docs.example:${port}/old.md`, { fetch: pinnedFetch({ lookup }) });
    assert.match(refused.error, /127\.0\.0\.1, which is not a public address/);
    assert.equal(hosts.length, 2);
  } finally {
    server.close();
  }
});
