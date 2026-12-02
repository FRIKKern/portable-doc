import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { rawAddress } from './import-url.js';

// import <address> against a fake fetch: no network.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-url-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const README = '# Repo\n\nSee [setup](./docs/a.md), [top](#repo) and [x](https://x.org/).\n\n![Logo](images/x.png)\n';
const page = (body, type = 'text/markdown; charset=utf-8', status = 200, statusText = 'OK') => new Response(body, { status, statusText, headers: { 'content-type': type } });

async function call(args, answer = () => page(README)) {
  const out = { stdout: '', stderr: '', asked: [] };
  const io = {
    stdout: (t) => void (out.stdout += t),
    stderr: (t) => void (out.stderr += t),
    readStdin: async () => '',
    stdinIsTTY: true,
    fetch: async (url, init) => (out.asked.push({ url, init }), answer(url)),
  };
  out.status = await main(['import', ...args], io);
  return out;
}
const docAt = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const hrefs = (doc) => JSON.stringify(doc).match(/"(?:href|src)":"[^"]*"/g);

test('an address imports as Markdown, its relative link and image full under it, meta.source set', async () => {
  const file = path.join(tmp, 'r.json');
  const r = await call(['https://example.org/repo/README.md', '-o', file]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.asked.length, 1);
  assert.equal(r.asked[0].url, 'https://example.org/repo/README.md');
  assert.equal(r.asked[0].init.headers['user-agent'], 'portable-doc');
  const doc = docAt(file);
  assert.equal(doc.meta.source, 'https://example.org/repo/README.md');
  assert.deepEqual(hrefs(doc), ['"href":"https://example.org/repo/docs/a.md"', '"href":"#repo"', '"href":"https://x.org/"', '"src":"https://example.org/repo/images/x.png"']);
});

test('a GitHub blob address is fetched through its raw form; text/plain is taken', async () => {
  const blob = 'https://github.com/acme/tool/blob/main/docs/README.md';
  assert.equal(rawAddress(blob), 'https://raw.githubusercontent.com/acme/tool/main/docs/README.md');
  const file = path.join(tmp, 'blob.json');
  const r = await call([blob, '-o', file], () => page(README, 'text/plain; charset=utf-8'));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.asked.map((a) => a.url), ['https://raw.githubusercontent.com/acme/tool/main/docs/README.md']);
  assert.equal(docAt(file).meta.source, blob);
});

test('a redirect is followed', async () => {
  const file = path.join(tmp, 'moved.json');
  const r = await call(['https://example.org/old.md', '-o', file], (url) => (url.endsWith('/old.md') ? new Response(null, { status: 301, headers: { location: '/new.md' } }) : page(README)));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.asked.map((a) => a.url), ['https://example.org/old.md', 'https://example.org/new.md']);
});

test('a 404 exits 2 naming it, and writes nothing', async () => {
  const file = path.join(tmp, 'gone.json');
  const r = await call(['https://example.org/gone.md', '-o', file], () => page('missing', 'text/plain', 404, 'Not Found'));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^https:\/\/example\.org\/gone\.md: the server answered 404 Not Found\n$/);
  assert.ok(!fs.existsSync(file));
  const j = await call(['https://example.org/gone.md', '-o', file, '--json'], () => page('missing', 'text/plain', 404, 'Not Found'));
  assert.equal(j.status, 2);
  assert.deepEqual(JSON.parse(j.stdout).error, { kind: 'read', message: 'the server answered 404 Not Found' });
});

test('an image/png answer is refused', async () => {
  const file = path.join(tmp, 'png.json');
  const r = await call(['https://example.org/logo.png', '-o', file], () => page(new Uint8Array([137, 80, 78, 71]), 'image/png'));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /image\/png is not Markdown or plain text/);
  assert.ok(!fs.existsSync(file));
});

test('a fetch that throws exits 2 in plain words', async () => {
  const r = await call(['https://example.org/a.md', '-o', path.join(tmp, 'x.json')], () => {
    throw new Error('connect failed');
  });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /cannot reach the host/);
});

test('an address with no -o is a usage error, and nothing is fetched', async () => {
  const r = await call(['https://example.org/repo/README.md']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /needs -o/);
  assert.equal(r.asked.length, 0);
});
