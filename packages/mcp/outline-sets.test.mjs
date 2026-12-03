// SPDX-License-Identifier: Apache-2.0
// MCP outline with docs: each doc's headings under its name, and with markdown: true the one contents list
// portable-doc outline <folder> --markdown prints for the same docs written as files under those names.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const words = (value) => [{ type: 'text', value }];
const guide = {
  title: 'Harbour guide',
  blocks: [
    { id: 'guide', type: 'heading', level: 1, text: 'Harbour guide' },
    { type: 'heading', level: 2, text: 'Fuel' },
    { type: 'paragraph', content: words('The fuel dock opens at six.') },
    { type: 'section', blocks: [{ type: 'heading', level: 2, text: 'Tide (noon)' }] },
  ],
};
const moorings = { blocks: [{ type: 'heading', level: 1, text: 'Moorings' }, { type: 'heading', level: 2, text: 'Fuel' }, { type: 'heading', level: 2, text: 'Fuel' }] };
const notes = { title: 'Loose notes', blocks: [{ type: 'paragraph', content: words('Ask at the harbour office.') }] };
// Sent out of order: the reply lists them sorted by name, as the folder walk does.
const docs = [{ name: 'notes.json', doc: notes }, { name: 'berths/moorings.json', doc: moorings }, { name: 'guide.json', doc: guide }];

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-outline-sets-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function cli(args) {
  let stdout = '';
  let stderr = '';
  const io = { stdout: (t) => void (stdout += t), stderr: (t) => void (stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const status = await main(args, io);
  return { stdout, stderr, status };
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test("three docs give each doc's title and headings under its name, sorted by name", async () => {
  const reply = await callTool({}, 'outline', { docs });
  assert.equal(reply.isError, undefined);
  const got = reply.structuredContent.docs;
  assert.deepEqual(got.map((d) => [d.name, d.title]), [['berths/moorings.json', 'moorings'], ['guide.json', 'Harbour guide'], ['notes.json', 'Loose notes']]);
  assert.deepEqual(got[1].headings, [
    { level: 1, text: 'Harbour guide', path: '/blocks/0', id: 'guide' },
    { level: 2, text: 'Fuel', path: '/blocks/1', id: null },
    { level: 2, text: 'Tide (noon)', path: '/blocks/3/blocks/0', id: null },
  ]);
  assert.deepEqual(got[2].headings, []);
  // The same headings outline gives each doc alone.
  for (const d of got) assert.deepEqual(d.headings, (await callTool({}, 'outline', { doc: docs.find((e) => e.name === d.name).doc })).structuredContent.headings);
});

test('markdown: true equals portable-doc outline <folder> --markdown on the same docs as files', async () => {
  const folder = path.join(tmp, 'handbook');
  for (const { name, doc } of docs) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), JSON.stringify(doc));
  }
  const want = await cli(['outline', folder, '--markdown']);
  assert.equal(want.status, 0, want.stderr);
  const reply = await callTool({}, 'outline', { docs, markdown: true });
  assert.deepEqual(reply.structuredContent, { markdown: want.stdout });
  assert.match(want.stdout, /^- \[moorings\]\(berths\/moorings\.html\)\n {2}- \[Moorings\]\(berths\/moorings\.html#moorings\)\n/);
  assert.match(want.stdout, /- \[Tide \(noon\)\]\(guide\.html#tide-noon\)/);
});

test('markdown: true with one doc gives the contents list outline --markdown prints for its file', async () => {
  const file = path.join(tmp, 'guide.json');
  fs.writeFileSync(file, JSON.stringify(guide));
  const want = await cli(['outline', file, '--markdown']);
  assert.deepEqual((await callTool({}, 'outline', { doc: guide, markdown: true })).structuredContent, { markdown: want.stdout });
  assert.deepEqual((await callTool({}, 'outline', { doc: notes, markdown: true })).structuredContent, { markdown: '' });
});

test('anchors: true adds each heading its anchor, per doc', async () => {
  const got = (await callTool({}, 'outline', { docs, anchors: true })).structuredContent.docs;
  assert.deepEqual(got[0].headings.map((h) => h.anchor), ['moorings', 'fuel', 'fuel-2']);
  assert.deepEqual(got[1].headings.map((h) => h.anchor), ['guide', 'fuel', 'tide-noon']);
  assert.equal((await callTool({}, 'outline', { docs })).structuredContent.docs[0].headings[0].anchor, undefined);
});

test('doc and docs together, neither, bad entries and anchors with markdown are InvalidParams', async () => {
  await assert.rejects(callTool({}, 'outline', { doc: guide, docs }), invalid(/doc and docs cannot be used together/));
  await assert.rejects(callTool({}, 'outline', {}), invalid(/outline needs doc, or docs/));
  await assert.rejects(callTool({}, 'outline', { docs: [] }), invalid(/1 to 200 \{ name, doc \} entries/));
  await assert.rejects(callTool({}, 'outline', { docs: [{ name: 'a.json', doc: guide }, { name: 'a.json', doc: notes }] }), invalid(/already the name of an earlier doc/));
  await assert.rejects(callTool({}, 'outline', { docs: [{ name: 'a.md', doc: guide }] }), invalid(/not a relative \.json path/));
  await assert.rejects(callTool({}, 'outline', { docs: [{ name: 'a.json', doc: 'text' }] }), invalid(/docs\[0\]\.doc must be an object with a blocks array/));
  await assert.rejects(callTool({}, 'outline', { docs, markdown: 'yes' }), invalid(/markdown must be true or false/));
  await assert.rejects(callTool({}, 'outline', { docs, anchors: true, markdown: true }), invalid(/give anchors or markdown, not both/));
});
