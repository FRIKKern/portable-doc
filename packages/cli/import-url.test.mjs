import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { rawUrl } from './import-url.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-url-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const README = '# Tool\n\nSee [setup](./docs/a.md), [top](#tool) and [site](https://x.org/).\n\n![Logo](images/x.png)\n';
const answer = (status, body = '', type = 'text/markdown; charset=utf-8') => new Response(status === 404 ? 'gone' : body, { status, headers: type ? { 'content-type': type } : {} });

// No network: every ask goes to `reply`, and each address asked is kept.
async function call(args, reply = () => answer(200, README)) {
  const out = { stdout: '', stderr: '', asked: [] };
  const io = {
    stdout: (t) => void (out.stdout += t),
    stderr: (t) => void (out.stderr += t),
    readStdin: async () => '',
    stdinIsTTY: true,
    stdoutIsTTY: false,
    env: {},
    fetch: async (url, init) => (out.asked.push({ url, init }), reply(url)),
  };
  out.status = await main(['import', ...args], io);
  return out;
}

test('a web address imports with each relative link and image full under it, and meta.source set', async () => {
  const file = path.join(tmp, 'r.json');
  const r = await call(['https://example.org/repo/README.md', '-o', file]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.asked.length, 1);
  assert.equal(r.asked[0].url, 'https://example.org/repo/README.md');
  assert.equal(r.asked[0].init.headers['user-agent'], 'portable-doc');
  const text = fs.readFileSync(file, 'utf8');
  const doc = JSON.parse(text);
  assert.equal(doc.meta.source, 'https://example.org/repo/README.md');
  assert.ok(text.includes('"https://example.org/repo/docs/a.md"'), text);
  assert.ok(text.includes('"https://example.org/repo/images/x.png"'), text);
  assert.ok(text.includes('"#tool"'), 'an anchor stays as written');
  assert.ok(text.includes('"https://x.org/"'), 'a full address stays as written');
  assert.ok(!text.includes('"./docs/a.md"') && !text.includes('"images/x.png"'), text);
});

test('a github.com blob page is fetched as its raw file; links resolve under the page', async () => {
  assert.equal(rawUrl('https://github.com/o/r/blob/main/docs/README.md#use'), 'https://raw.githubusercontent.com/o/r/main/docs/README.md');
  const file = path.join(tmp, 'blob.json');
  const r = await call(['https://github.com/o/r/blob/main/README.md', '-o', file], () => answer(200, README, 'text/plain; charset=utf-8'));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.asked[0].url, 'https://raw.githubusercontent.com/o/r/main/README.md');
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.includes('"https://github.com/o/r/blob/main/docs/a.md"'), text);
  assert.equal(JSON.parse(text).meta.source, 'https://github.com/o/r/blob/main/README.md');
});

test('a redirect is followed', async () => {
  const file = path.join(tmp, 'moved.json');
  const r = await call(['https://example.org/old.md', '-o', file], (url) => (url.endsWith('/old.md') ? new Response(null, { status: 301, headers: { location: '/new/README.md' } }) : answer(200, README)));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.asked.map((a) => a.url), ['https://example.org/old.md', 'https://example.org/new/README.md']);
});

test('a 404 exits 2 naming the address and the status, and writes nothing', async () => {
  const file = path.join(tmp, 'gone.json');
  const r = await call(['https://example.org/gone.md', '-o', file], () => answer(404));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /https:\/\/example\.org\/gone\.md: cannot fetch: HTTP 404/);
  assert.ok(!fs.existsSync(file));
});

test('an answer that is not text is refused', async () => {
  const file = path.join(tmp, 'png.json');
  const r = await call(['https://example.org/logo.png', '-o', file], () => answer(200, 'PNG', 'image/png'));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /cannot fetch: not text: image\/png/);
  assert.ok(!fs.existsSync(file));
  const html = await call(['https://example.org/page', '-o', file], () => answer(200, '<p>hi</p>', 'text/html'));
  assert.equal(html.status, 2);
  assert.match(html.stderr, /not text: text\/html/);
});

test('a network failure exits 2 in plain words; --json gives a read error', async () => {
  const file = path.join(tmp, 'down.json');
  const r = await call(['https://nowhere.invalid/README.md', '-o', file, '--json'], () => {
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
  });
  assert.equal(r.status, 2);
  assert.deepEqual(JSON.parse(r.stdout), { ok: false, file: 'https://nowhere.invalid/README.md', error: { kind: 'read', message: 'cannot fetch: the host does not resolve' } });
});

test('a web address without -o is a usage error and asks nothing', async () => {
  for (const args of [['https://example.org/README.md'], ['https://example.org/README.md', '-o', '-']]) {
    const r = await call(args);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /importing a web address needs -o/);
    assert.equal(r.asked.length, 0);
  }
});
