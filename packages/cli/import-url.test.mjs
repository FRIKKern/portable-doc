// SPDX-License-Identifier: Apache-2.0
// import <https address> -o doc.json fetches the Markdown and makes its relative links and images full
// addresses under the page, meta.source the address. The fetch is a fake: no network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { addresses } from './link-list.js';
import { dotRelative, rawUrl } from './import-url.js';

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
