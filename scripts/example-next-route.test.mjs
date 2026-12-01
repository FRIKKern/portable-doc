import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { GET } from '../examples/next-route/app/docs/[slug]/route.mjs';

// The Next.js route example's handler, called as Next calls it, against the workspace packages so
// the example cannot rot. It reads docs/ from the working folder, as a Next app does from its root.

const app = fileURLToPath(new URL('../examples/next-route/', import.meta.url));
process.chdir(app);

const get = (slug, query = '', headers = {}) =>
  GET(new Request(`http://x/docs/${slug}${query}`, { headers }), { params: Promise.resolve({ slug }) });

test('the guide answers an HTML page holding its h1 anchor id', async () => {
  const res = await get('guide');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(res.headers.get('vary'), 'Accept');
  const html = await res.text();
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<title>Writing a guide<\/title>/);
  assert.match(html, /<h1[^>]* id="writing-a-guide"/);
});

test('?format=md answers Markdown opening with front matter', async () => {
  const res = await get('guide', '?format=md');
  assert.equal(res.headers.get('content-type'), 'text/markdown; charset=utf-8');
  const md = await res.text();
  assert.ok(md.startsWith('---\ntitle: Writing a guide\n'), md);
  assert.match(md, /^# Writing a guide$/m);
});

test('Accept picks the format when ?format= is absent', async () => {
  const text = await get('guide', '', { accept: 'text/plain' });
  assert.equal(text.headers.get('content-type'), 'text/plain; charset=utf-8');
  const body = await text.text();
  assert.match(body, /Writing a guide/);
  assert.doesNotMatch(body, /<h1|^#/m);
  const md = await get('guide', '', { accept: 'text/markdown, text/html;q=0.5' });
  assert.equal(md.headers.get('content-type'), 'text/markdown; charset=utf-8');
  const browser = await get('guide', '', { accept: 'text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.5' });
  assert.equal(browser.headers.get('content-type'), 'text/html; charset=utf-8');
});

test('each format has its own ETag, and a matching If-None-Match gets 304', async () => {
  const html = (await get('guide')).headers.get('etag');
  const md = (await get('guide', '?format=md')).headers.get('etag');
  assert.match(html, /^"[\w-]+"$/);
  assert.notEqual(html, md);
  assert.equal((await get('guide')).headers.get('etag'), html, 'the same doc gives the same ETag');
  const again = await get('guide', '', { 'if-none-match': html });
  assert.equal(again.status, 304);
  assert.equal(await again.text(), '');
});

test('a path separator or an unknown slug gets 404, an unknown format 400', async () => {
  for (const slug of ['..%2Fsecret', '../secret', 'a/b', 'nope', '']) assert.equal((await get(slug)).status, 404, slug);
  assert.equal((await get('guide', '?format=pdf')).status, 400);
});

test('a doc failing validate gets 500 naming its code', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'next-route-'));
  try {
    fs.mkdirSync(path.join(dir, 'docs'));
    fs.writeFileSync(path.join(dir, 'docs', 'bad.json'), JSON.stringify({ blocks: [{ type: 'no-such-block' }] }));
    process.chdir(dir);
    const res = await get('bad');
    assert.equal(res.status, 500);
    assert.match(await res.text(), /unknown_block_type at \/blocks\/0/);
  } finally {
    process.chdir(app);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
