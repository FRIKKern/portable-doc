// SPDX-License-Identifier: Apache-2.0
// MCP feed with per_tag gives the feeds portable-doc feed --per-tag writes beside the main one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const post = (title, date, tags) => ({ title, meta: { date, tags }, blocks: [{ type: 'paragraph', text: `${title} in a few words.` }] });

// Four dated posts tagged a and b, and a draft whose tag gives no feed.
const docs = [
  { name: 'one.json', doc: post('One', '2026-11-01', ['a']) },
  { name: 'two.json', doc: post('Two', '2026-11-02', ['a', 'b']) },
  { name: 'notes/three.json', doc: post('Three', '2026-11-03', ['b']) },
  { name: 'four.json', doc: post('Four', '2026-11-04', [' a ', 'a']) },
  { name: 'draft.json', doc: { ...post('Draft', '2026-11-05', ['c']), meta: { date: '2026-11-05', tags: ['c'], draft: true } } },
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-feed-tags-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const blog = path.join(tmp, 'blog');
for (const { name, doc } of docs) {
  fs.mkdirSync(path.dirname(path.join(blog, name)), { recursive: true });
  fs.writeFileSync(path.join(blog, name), JSON.stringify(doc));
}

const realFetch = globalThis.fetch;
let fetches = 0;
globalThis.fetch = async () => {
  fetches += 1;
  throw new Error('feed must not fetch');
};
after(() => {
  globalThis.fetch = realFetch;
});

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

/** What feed --per-tag writes into a fresh folder: { main, feeds: { 'feeds/a.xml': text } }. */
async function written(out, flags) {
  const file = path.join(tmp, out, 'feed.out');
  const r = await cli(['feed', blog, '--base-url', 'https://example.org/blog', '--title', 'News', '-o', file, '--per-tag', ...flags]);
  assert.equal(r.status, 0, r.stderr);
  const dir = path.join(tmp, out, 'feeds');
  const feeds = Object.fromEntries(fs.readdirSync(dir).sort().map((f) => [`feeds/${f}`, fs.readFileSync(path.join(dir, f), 'utf8')]));
  return { main: fs.readFileSync(file, 'utf8'), feeds };
}

const asFiles = (feeds) => Object.fromEntries(feeds.map((f) => [f.file, f.feed]));

test('per_tag gives the main feed and one feed per tag, as feed --per-tag writes them', async () => {
  const reply = await callTool({}, 'feed', { docs, base_url: 'https://example.org/blog', title: 'News', per_tag: true });
  assert.equal(reply.isError, undefined, reply.content[0].text);
  const { feed, entries, feeds } = reply.structuredContent;
  const cliOut = await written('atom', []);
  assert.equal(feed, cliOut.main);
  assert.equal(entries, 4);
  assert.deepEqual(feeds.map((f) => [f.tag, f.file]), [['a', 'feeds/a.xml'], ['b', 'feeds/b.xml']]);
  assert.deepEqual(asFiles(feeds), cliOut.feeds);
  assert.match(feeds[0].feed, /<title>News — a<\/title>/);
  assert.equal(feeds[0].feed.match(/<entry>/g).length, 3);
  assert.equal(feeds[1].feed.match(/<entry>/g).length, 2);
});

test('format json and limit shape the tag feeds as the flags do, files ending .json', async () => {
  const reply = await callTool({}, 'feed', { docs, base_url: 'https://example.org/blog', title: 'News', format: 'json', limit: 1, per_tag: true });
  assert.equal(reply.isError, undefined, reply.content[0].text);
  const cliOut = await written('json', ['--format', 'json', '--limit', '1']);
  assert.equal(reply.structuredContent.feed, cliOut.main);
  assert.deepEqual(asFiles(reply.structuredContent.feeds), cliOut.feeds);
  assert.deepEqual(Object.keys(cliOut.feeds), ['feeds/a.json', 'feeds/b.json']);
});

test('tags [a] gives only the a feed, the one --tags a writes', async () => {
  const reply = await callTool({}, 'feed', { docs, base_url: 'https://example.org/blog', title: 'News', per_tag: true, tags: ['a'] });
  assert.equal(reply.isError, undefined, reply.content[0].text);
  const cliOut = await written('only-a', ['--tags', 'a']);
  assert.deepEqual(reply.structuredContent.feeds.map((f) => f.tag), ['a']);
  assert.deepEqual(asFiles(reply.structuredContent.feeds), cliOut.feeds);
});

test('without per_tag there are no feeds, and tags alone is InvalidParams', async () => {
  const reply = await callTool({}, 'feed', { docs, base_url: 'https://example.org/blog' });
  assert.equal(Object.hasOwn(reply.structuredContent, 'feeds'), false);
  await assert.rejects(callTool({}, 'feed', { docs, base_url: 'https://example.org/blog', tags: ['a'] }), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams);
    assert.match(e.message, /per_tag/);
    return true;
  });
});

test('base_url is never fetched', () => {
  assert.equal(fetches, 0);
});
