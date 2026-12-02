// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

// Four posts: two dated (one in a subfolder), a dated draft and an undated note.
const docs = [
  { name: 'a.json', doc: { title: 'Tom & Jerry <3', meta: { date: '2026-11-01' }, blocks: [{ type: 'paragraph', text: 'Fish&chips <tag> here.' }] } },
  { name: 'notes/b.json', doc: { meta: { published: '2026-12-01T09:30:00+01:00', updated: '2026-12-02' }, blocks: [{ type: 'heading', level: 1, text: 'Second "post"' }, { type: 'paragraph', text: 'More words.' }] } },
  { name: 'draft.json', doc: { title: 'Not yet', meta: { date: '2026-12-05', draft: true }, blocks: [{ type: 'paragraph', text: 'Draft.' }] } },
  { name: 'undated.json', doc: { title: 'Someday', blocks: [{ type: 'paragraph', text: 'No date.' }] } },
];

// The same posts written as files, for portable-doc feed.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-feed-tool-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const blog = path.join(tmp, 'blog');
for (const { name, doc } of docs) {
  fs.mkdirSync(path.dirname(path.join(blog, name)), { recursive: true });
  fs.writeFileSync(path.join(blog, name), JSON.stringify(doc));
}

// Every call here runs with fetch stubbed: base_url is written into the feed, never asked.
const realFetch = globalThis.fetch;
let fetches = 0;
globalThis.fetch = async () => {
  fetches += 1;
  throw new Error('feed must not fetch');
};
after(() => {
  globalThis.fetch = realFetch;
});

const LEFT = [
  { name: 'draft.json', reason: 'meta.draft is true, left out of the feed' },
  { name: 'undated.json', reason: 'no meta.date or meta.published as an ISO date, left out of the feed' },
];

test('feed is listed, local, and needs docs and base_url', () => {
  const tool = TOOLS.find((t) => t.name === 'feed');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['docs', 'base_url']);
  assert.match(tool.description, /never fetched/);
});

test('the Atom feed is what portable-doc feed writes for the same files, two entries newest first, the draft and the undated doc left out', async () => {
  const reply = await callTool({}, 'feed', { docs, base_url: 'https://example.org/blog', title: 'News & notes' });
  assert.equal(reply.isError, undefined, reply.content[0].text);
  const { feed, format, entries, left_out } = reply.structuredContent;
  const r = await cli(['feed', blog, '--base-url', 'https://example.org/blog', '--title', 'News & notes']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(feed, r.stdout);
  assert.equal(format, 'atom');
  assert.equal(entries, 2);
  assert.deepEqual([...feed.matchAll(/<link rel="alternate" href="(.*)"\/>/g)].map((m) => m[1]).slice(1), ['https://example.org/blog/notes/b.html', 'https://example.org/blog/a.html']);
  assert.deepEqual(left_out, LEFT);
  // The reason for the undated doc is the one the CLI prints on stderr.
  assert.equal(r.stderr, `${path.join(blog, 'undated.json')}: ${LEFT[1].reason}\n`);
});

test('format json is what portable-doc feed --format json writes, and limit and ext shape it as the flags do', async () => {
  const reply = await callTool({}, 'feed', { docs, base_url: 'http://localhost:8080/', format: 'json', title: 'blog' });
  const r = await cli(['feed', blog, '--base-url', 'http://localhost:8080/', '--format', 'json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(reply.structuredContent.feed, r.stdout);
  assert.equal(reply.structuredContent.format, 'json');
  assert.deepEqual(reply.structuredContent.left_out, LEFT);

  // The order sent does not matter: newest first, then by name.
  const one = await callTool({}, 'feed', { docs: [...docs].reverse(), base_url: 'https://example.org', format: 'json', title: 'blog', limit: 1, ext: '/' });
  const r1 = await cli(['feed', blog, '--base-url', 'https://example.org', '--format', 'json', '--limit', '1', '--ext', '/']);
  assert.equal(one.structuredContent.feed, r1.stdout);
  assert.equal(one.structuredContent.entries, 1);
  assert.deepEqual(JSON.parse(one.structuredContent.feed).items.map((i) => i.url), ['https://example.org/notes/b/']);
  assert.equal(fetches, 0, 'no fetch, the base_url only written');
});

test('a base_url that is not http or https, a duplicate name, a bad name or a non-doc is InvalidParams naming it', async () => {
  const post = docs[0];
  await assert.rejects(callTool({}, 'feed', { docs, base_url: 'ftp://x' }), invalid(/base_url must be an http or https address, not "ftp:\/\/x"/));
  await assert.rejects(callTool({}, 'feed', { docs, base_url: 'example.org' }), invalid(/base_url must be an http or https address/));
  await assert.rejects(callTool({}, 'feed', { docs: [post, post], base_url: 'https://example.org' }), invalid(/docs\[1\]\.name "a\.json" is a duplicate/));
  await assert.rejects(callTool({}, 'feed', { docs: [{ ...post, name: '../a.json' }], base_url: 'https://example.org' }), invalid(/docs\[0\]\.name "\.\.\/a\.json" is not a relative path/));
  await assert.rejects(callTool({}, 'feed', { docs: [{ ...post, name: 'a.md' }], base_url: 'https://example.org' }), invalid(/docs\[0\]\.name "a\.md" is not a \.json path/));
  await assert.rejects(callTool({}, 'feed', { docs: [{ name: 'a.json', doc: 'hi' }], base_url: 'https://example.org' }), invalid(/docs\[0\]\.doc must be/));
  await assert.rejects(callTool({}, 'feed', { docs, base_url: 'https://example.org', ext: 'html' }), invalid(/ext is an extension/));
  assert.equal(fetches, 0);
});
