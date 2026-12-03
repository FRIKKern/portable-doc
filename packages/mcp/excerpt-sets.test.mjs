// SPDX-License-Identifier: Apache-2.0
// MCP excerpt with docs: one listing of a set of docs for an index or tag page, by the listing code the CLI
// shares (../cli/excerpt-index.js), newest first, drafts only on request, grouped by tag on request.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { toExcerpt } from '@portable-doc/text';
import { stats } from '../cli/doc-stats.js';
import { excerptIndex } from '../cli/excerpt-index.js';
import { TOOLS, callTool } from './tools.js';

const para = (text) => ({ type: 'paragraph', text });
const OLDER = { title: 'Harbour opens', meta: { date: '2026-10-01', tags: ['harbour', ' tides ', 'harbour', 3] }, blocks: [para('The harbour opened on the first of October with ten berths.')] };
const NEWER = { meta: { published: '2026-11-15T09:30:00+01:00', updated: '2026-11-20' }, blocks: [{ type: 'heading', level: 1, text: 'Winter hours' }, para('The dock closes at four.')] };
const UNDATED = { blocks: [para('Bring a rope and a lamp.')] };
const DRAFT = { title: 'Spring plans', meta: { date: '2026-12-01', draft: true }, blocks: [para('Not ready yet.')] };
const DOCS = [
  { name: 'posts/older.json', doc: OLDER },
  { name: 'notes/undated.json', doc: UNDATED },
  { name: 'posts/draft.json', doc: DRAFT },
  { name: 'posts/newer.json', doc: NEWER },
];

const call = (args) => callTool({}, 'excerpt', args).then((r) => r.structuredContent);
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};
const item = (path, doc, fields, want = { words: 40 }) => ({ path, excerpt: toExcerpt(doc, want), words: stats(doc).words, minutes: stats(doc).minutes, ...fields });

test('excerpt takes doc or docs, with drafts and by_tag beside docs', () => {
  const { inputSchema } = TOOLS.find((t) => t.name === 'excerpt');
  assert.deepEqual(inputSchema.required, []);
  for (const key of ['docs', 'drafts', 'by_tag']) assert.ok(Object.hasOwn(inputSchema.properties, key), key);
  assert.equal(inputSchema.properties.docs.maxItems, 500);
});

test('four docs give the three that are not drafts, newest first and undated last, as the shared listing gives them', async () => {
  const reply = await call({ docs: DOCS });
  assert.deepEqual(reply, {
    items: [
      item('posts/newer.json', NEWER, { title: 'Winter hours', date: '2026-11-15T08:30:00Z', updated: '2026-11-20T00:00:00Z', tags: [], draft: false }),
      item('posts/older.json', OLDER, { title: 'Harbour opens', date: '2026-10-01T00:00:00Z', updated: null, tags: ['harbour', 'tides'], draft: false }),
      item('notes/undated.json', UNDATED, { title: 'undated', date: null, updated: null, tags: [], draft: false }),
    ],
  });
  // excerpt --index lists the same docs written as files under those names by this code, not a copy.
  assert.deepEqual(reply, excerptIndex(DOCS.map(({ name, doc }) => ({ path: name, doc }))));
  const cut = await call({ docs: DOCS, words: 3 });
  assert.deepEqual(cut.items.map((i) => i.excerpt), ['Winter hours The…', 'The harbour opened…', 'Bring a rope…']);
  assert.deepEqual(cut, excerptIndex(DOCS.map(({ name, doc }) => ({ path: name, doc })), { want: { words: 3 } }));
});

test('drafts: true lists the draft too, by its date', async () => {
  const { items } = await call({ docs: DOCS, drafts: true });
  assert.deepEqual(items.map((i) => i.path), ['posts/draft.json', 'posts/newer.json', 'posts/older.json', 'notes/undated.json']);
  assert.deepEqual(items[0], item('posts/draft.json', DRAFT, { title: 'Spring plans', date: '2026-12-01T00:00:00Z', updated: null, tags: [], draft: true }));
});

test('by_tag maps each tag, sorted, to the paths of its docs in listing order', async () => {
  const docs = [...DOCS, { name: 'posts/tides.json', doc: { meta: { date: '2026-11-01', tags: ['tides'] }, blocks: [para('High water at noon.')] } }];
  const reply = await call({ docs, by_tag: true });
  assert.deepEqual(reply.tags, { harbour: ['posts/older.json'], tides: ['posts/tides.json', 'posts/older.json'] });
  assert.equal((await call({ docs })).tags, undefined);
  assert.deepEqual((await call({ docs: [{ name: '__proto__.json', doc: { meta: { tags: ['__proto__'] }, blocks: [] } }], by_tag: true })).tags, JSON.parse('{"__proto__":["__proto__.json"]}'));
});

test('doc and docs together, neither, and the arguments that go with only one of them are InvalidParams', async () => {
  await assert.rejects(call({ doc: UNDATED, docs: DOCS }), invalid(/doc and docs cannot be used together/));
  await assert.rejects(call({}), invalid(/needs doc, or docs/));
  await assert.rejects(call({ docs: DOCS, section: 'start' }), invalid(/section goes with doc/));
  await assert.rejects(call({ doc: UNDATED, drafts: true }), invalid(/drafts goes with docs/));
  await assert.rejects(call({ doc: UNDATED, by_tag: false }), invalid(/by_tag goes with docs/));
  await assert.rejects(call({ docs: [] }), invalid(/1 to 500/));
  await assert.rejects(call({ docs: [DOCS[0], DOCS[0]] }), invalid(/docs\[1\]\.name "posts\/older.json" is already/));
  await assert.rejects(call({ docs: [{ name: '../older.json', doc: OLDER }] }), invalid(/relative file name/));
  await assert.rejects(call({ docs: [{ name: 'a.json', doc: { title: 'x' } }] }), invalid(/docs\[0\]\.doc must be an object with a blocks array/));
  await assert.rejects(call({ docs: DOCS, words: 0 }), invalid(/words must be a whole number from 1 to 500/));
  assert.deepEqual(await call({ doc: UNDATED, words: 2 }), { excerpt: 'Bring a…' });
});
