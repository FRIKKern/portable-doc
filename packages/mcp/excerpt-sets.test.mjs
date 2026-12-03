// SPDX-License-Identifier: Apache-2.0
// MCP excerpt on a list of { name, doc } gives the listing portable-doc excerpt --index writes for a folder
// holding the same docs under those names (its docs as items): newest date first, drafts left out unless
// drafts, and with by_tag each tag's paths. doc and docs together is InvalidParams. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });

// Given out of order: the listing sorts them, as excerpt --index does.
const docs = [
  { name: 'notes.json', doc: [{ type: 'heading', level: 1, text: 'Loose notes' }, para('Notes about the harbour office and its opening hours.')] },
  { name: 'guide.json', doc: { title: 'Harbour guide', meta: { date: '2026-01-05' }, blocks: [para('Read the tide tables before you sail out of the harbour.')] } },
  { name: 'draft.json', doc: { title: 'Winter plans', meta: { date: '2026-04-01', draft: true }, blocks: [para('Not ready yet.')] } },
  { name: 'news/spring.json', doc: { title: 'Spring opening', meta: { date: '2026-03-01', tags: ['harbour', 'news'] }, blocks: [para('The fuel dock opens again in March for every boat.')] } },
];

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-excerpt-sets-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const folder = path.join(tmp, 'site');
for (const d of docs) {
  fs.mkdirSync(path.dirname(path.join(folder, d.name)), { recursive: true });
  fs.writeFileSync(path.join(folder, d.name), JSON.stringify(d.doc));
}

/** excerpt <folder> --index - with `flags`, as JSON. */
async function cli(flags = []) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  assert.equal(await main(['excerpt', folder, '--index', '-', ...flags], io), 0);
  return JSON.parse(out);
}
async function call(args) {
  const reply = await callTool({}, 'excerpt', args);
  assert.equal(reply.isError, undefined, reply.content[0].text);
  return reply.structuredContent;
}
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('four docs, two dated, one draft and one tagged, give three items newest first, equal to excerpt --index on the same files', async () => {
  const reply = await call({ docs });
  assert.deepEqual(reply, { items: (await cli()).docs });
  assert.deepEqual(
    reply.items.map((r) => [r.path, r.title, r.date, r.tags, r.draft]),
    [
      ['news/spring.json', 'Spring opening', '2026-03-01', ['harbour', 'news'], false],
      ['guide.json', 'Harbour guide', '2026-01-05', [], false],
      ['notes.json', 'Loose notes', null, [], false],
    ],
  );
  assert.equal(reply.items[1].excerpt, 'Read the tide tables before you sail out of the harbour.');
  assert.deepEqual(await call({ docs, words: 3 }), { items: (await cli(['--words', '3'])).docs });
  assert.equal((await call({ docs, chars: 20 })).items[0].excerpt, (await cli(['--chars', '20'])).docs[0].excerpt);
});

test('drafts: true keeps the draft, in date order', async () => {
  const reply = await call({ docs, drafts: true });
  assert.deepEqual(reply, { items: (await cli(['--drafts'])).docs });
  assert.deepEqual(reply.items.map((r) => [r.path, r.draft]), [['draft.json', true], ['news/spring.json', false], ['guide.json', false], ['notes.json', false]]);
});

test('by_tag maps each tag to its docs\' paths, as --by-tag does', async () => {
  const reply = await call({ docs, by_tag: true });
  const listing = await cli(['--by-tag']);
  assert.deepEqual(reply, { items: listing.docs, tags: listing.tags });
  assert.deepEqual(reply.tags, { harbour: ['news/spring.json'], news: ['news/spring.json'] });
  assert.equal(Object.hasOwn(await call({ docs }), 'tags'), false);
});

test('doc and docs together, section with docs, drafts or by_tag without docs and bad entries are InvalidParams', async () => {
  const doc = docs[1].doc;
  await assert.rejects(callTool({}, 'excerpt', { doc, docs }), invalid(/doc and docs cannot be used together/));
  await assert.rejects(callTool({}, 'excerpt', {}), invalid(/needs doc, or docs/));
  await assert.rejects(callTool({}, 'excerpt', { docs, section: 'start' }), invalid(/section cannot go with docs/));
  await assert.rejects(callTool({}, 'excerpt', { doc, drafts: true }), invalid(/drafts goes with docs/));
  await assert.rejects(callTool({}, 'excerpt', { doc, by_tag: true }), invalid(/by_tag goes with docs/));
  await assert.rejects(callTool({}, 'excerpt', { docs: [docs[0], docs[0]] }), invalid(/already the name of an earlier doc/));
  await assert.rejects(callTool({}, 'excerpt', { docs: [{ name: '../out.json', doc }] }), invalid(/relative file name/));
  await assert.rejects(callTool({}, 'excerpt', { docs: [{ name: 'a.json', doc: { nope: 1 } }] }), invalid(/docs\[0\]\.doc/));
  await assert.rejects(callTool({}, 'excerpt', { docs, words: 0 }), invalid(/words must be a whole number from 1 to 500/));
});
