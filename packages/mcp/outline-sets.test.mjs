// SPDX-License-Identifier: Apache-2.0
// MCP outline on a list of { name, doc } gives each doc's headings under its name and, with markdown: true,
// the one contents list portable-doc outline <folder> --markdown prints for the same docs as files. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const heading = (level, text) => ({ type: 'heading', level, text });
const docs = [
  { name: 'tides.json', doc: { title: 'Tide tables', blocks: [heading(1, 'High water'), heading(2, 'Spring tides')] } },
  { name: 'guide/fuel.json', doc: [heading(2, 'Opening hours'), { type: 'paragraph', content: [{ type: 'text', value: 'The dock opens at six.' }] }] },
  { name: 'berths.json', doc: { title: 'Berths', blocks: [heading(1, 'Visitors'), heading(2, 'Rafting up'), heading(2, 'Rafting up')] } },
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-outline-sets-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
for (const d of docs) {
  fs.mkdirSync(path.dirname(path.join(tmp, d.name)), { recursive: true });
  fs.writeFileSync(path.join(tmp, d.name), JSON.stringify(d.doc));
}

async function cli(args) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: true };
  const status = await main(args, io);
  return { stdout, status };
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test("three docs give each doc's title and headings under its name, sorted by name as outline <folder> lists them", async () => {
  const reply = await callTool({}, 'outline', { docs });
  assert.equal(reply.isError, undefined, reply.content[0].text);
  const out = reply.structuredContent.docs;
  assert.deepEqual(out.map((d) => [d.name, d.title]), [['berths.json', 'Berths'], ['guide/fuel.json', 'fuel'], ['tides.json', 'Tide tables']]);
  assert.deepEqual(out[0].headings, [
    { level: 1, text: 'Visitors', path: '/blocks/0', id: null },
    { level: 2, text: 'Rafting up', path: '/blocks/1', id: null },
    { level: 2, text: 'Rafting up', path: '/blocks/2', id: null },
  ]);
  const run = await cli(['outline', tmp, '--json']);
  assert.equal(run.status, 0);
  assert.deepEqual(out.map((d) => d.headings), JSON.parse(run.stdout).map((d) => d.headings));
});

test('markdown: true equals portable-doc outline <folder> --markdown on the same files', async () => {
  const run = await cli(['outline', tmp, '--markdown']);
  assert.equal(run.status, 0);
  const { markdown } = (await callTool({}, 'outline', { docs, markdown: true })).structuredContent;
  assert.equal(markdown, run.stdout);
  assert.match(markdown, /^- \[Berths\]\(berths\.html\)\n {2}- \[Visitors\]\(berths\.html#visitors\)\n/);
  assert.match(markdown, /\(berths\.html#rafting-up-2\)/);
  assert.match(markdown, /- \[fuel\]\(guide\/fuel\.html\)\n {2}- \[Opening hours\]\(guide\/fuel\.html#opening-hours\)/);
});

test('anchors: true adds each heading its anchor, per doc', async () => {
  const out = (await callTool({}, 'outline', { docs, anchors: true })).structuredContent.docs;
  assert.deepEqual(out[0].headings.map((h) => h.anchor), ['visitors', 'rafting-up', 'rafting-up-2']);
  assert.deepEqual(out[2].headings.map((h) => h.anchor), ['high-water', 'spring-tides']);
  assert.equal((await callTool({}, 'outline', { docs })).structuredContent.docs[0].headings[0].anchor, undefined);
});

test('doc and docs together, neither, a bad entry or anchors with markdown is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'outline', { doc: docs[0].doc, docs }), invalid(/doc and docs cannot be used together/));
  await assert.rejects(callTool({}, 'outline', {}), invalid(/needs doc, or docs/));
  await assert.rejects(callTool({}, 'outline', { docs: [] }), invalid(/1 to 200/));
  await assert.rejects(callTool({}, 'outline', { docs: [docs[0], docs[0]] }), invalid(/already the name/));
  await assert.rejects(callTool({}, 'outline', { docs: [{ name: '../up.json', doc: docs[0].doc }] }), invalid(/relative file name/));
  await assert.rejects(callTool({}, 'outline', { docs: [{ name: 'a.json', doc: 'a doc' }] }), invalid(/docs\[0\]\.doc/));
  await assert.rejects(callTool({}, 'outline', { docs, anchors: true, markdown: true }), invalid(/anchors or markdown/));
});

test('markdown: true on one doc gives its contents list, as outline --markdown prints for a file', async () => {
  const run = await cli(['outline', path.join(tmp, 'tides.json'), '--markdown']);
  const { markdown } = (await callTool({}, 'outline', { doc: docs[0].doc, markdown: true })).structuredContent;
  assert.equal(markdown, run.stdout);
  assert.equal(markdown, '- [High water](#high-water)\n  - [Spring tides](#spring-tides)\n');
});
