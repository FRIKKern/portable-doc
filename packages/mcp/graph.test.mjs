// SPDX-License-Identifier: Apache-2.0
// The graph tool maps which docs sent link to which, as portable-doc graph --json maps the same docs as files.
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

const para = (content) => ({ type: 'paragraph', content });
const link = (href, text) => ({ type: 'link', href, children: [{ type: 'text', value: text }] });
// a links b and c, c links b by its title as a wikilink, d links nothing and nothing links d.
const docs = [
  { name: 'a.json', doc: { title: 'A', blocks: [para([link('./b.json', 'to b')]), para([link('./c.json#top', 'to c')])] } },
  { name: 'b.json', doc: { title: 'B title', blocks: [para([{ type: 'text', value: 'B.' }])] } },
  { name: 'c.json', doc: { title: 'C', blocks: [{ type: 'heading', level: 2, id: 'top', text: 'Top' }, para([{ type: 'wikilink', target: 'B title', children: [] }])] } },
  { name: 'd.json', doc: { blocks: [para([{ type: 'text', value: 'Alone.' }])] } },
];

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-graph-')));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
for (const { name, doc } of docs) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));

async function cliGraph(extra = []) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  await main(['graph', dir, '--json', ...extra], io);
  return JSON.parse(out);
}
const rel = (f) => path.relative(dir, f);

const graph = async (args) => (await callTool({}, 'graph', args)).structuredContent;

test('graph comes after search, local, read-only and idempotent, and takes 2 to 50 docs', () => {
  const tool = TOOLS[TOOLS.findIndex((t) => t.name === 'search') + 1];
  assert.equal(tool.name, 'graph');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['docs']);
  assert.equal(tool.inputSchema.properties.docs.minItems, 2);
  assert.equal(tool.inputSchema.properties.docs.maxItems, 50);
});

test('four docs give three edges with their kinds, b backlinked by a and c, d the orphan, as graph --json', async () => {
  const reply = await callTool({}, 'graph', { docs, root: 'a.json' });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  const { edges, backlinks, orphans, missing } = reply.structuredContent;
  assert.deepEqual(edges.map((e) => [e.from, e.to, e.path, e.kind]), [
    ['a.json', 'b.json', '/blocks/0', 'link'],
    ['a.json', 'c.json', '/blocks/1', 'link'],
    ['c.json', 'b.json', '/blocks/1', 'wikilink'],
  ]);
  assert.deepEqual(backlinks, { 'a.json': [], 'b.json': ['a.json', 'c.json'], 'c.json': ['a.json'], 'd.json': [] });
  assert.deepEqual(orphans, ['d.json']);
  assert.deepEqual(missing, []);
  const cli = await cliGraph();
  assert.deepEqual(edges.map(({ kind, ...e }) => e), cli.edges.map((e) => ({ ...e, from: rel(e.from), to: rel(e.to) })));
  assert.deepEqual(orphans, (await cliGraph(['--orphans', '--root-doc', 'a.json'])).map(rel));
});

test('orphans: true gives only the orphans; with root d, a is the one; to d gives no edges and no backlinks', async () => {
  assert.deepEqual(await graph({ docs, orphans: true }), { orphans: ['a.json', 'd.json'] });
  assert.deepEqual(await graph({ docs, orphans: true, root: 'd.json' }), { orphans: ['a.json'] });
  assert.deepEqual(await graph({ docs, to: 'd.json' }), { edges: [], backlinks: { 'd.json': [] } });
  const toB = await graph({ docs, to: 'b.json' });
  assert.deepEqual(toB.backlinks, { 'b.json': ['a.json', 'c.json'] });
  assert.deepEqual(toB.edges.map(({ from, href, path: at, text }) => ({ from, href, path: at, text })), (await cliGraph(['--to', 'b.json'])).map((b) => ({ ...b, from: rel(b.from) })));
});

test('a link in a folder resolves from its doc, and a .json address or wikilink naming no doc sent is missing', async () => {
  const nested = [
    { name: 'index.json', doc: [para([link('guide/setup.json', 'setup'), link('./gone.json', 'gone')])] },
    { name: 'guide/setup.json', doc: [para([link('../index.json#top', 'home'), { type: 'wikilink', target: 'Nowhere', children: [] }])] },
  ];
  const reply = await graph({ docs: nested });
  assert.deepEqual(reply.edges.map((e) => [e.from, e.to, e.kind]), [['index.json', 'guide/setup.json', 'link'], ['guide/setup.json', 'index.json', 'link']]);
  assert.deepEqual(reply.missing, [
    { from: 'index.json', href: './gone.json', path: '/blocks/0', kind: 'link' },
    { from: 'guide/setup.json', href: '[[Nowhere]]', path: '/blocks/0', kind: 'wikilink' },
  ]);
});

test('a name that is not a relative .json path, a name used twice and a to naming no doc are InvalidParams', async () => {
  for (const name of ['/abs.json', '../up.json', 'a.md', './a.json', 'x\\a.json', 'a//b.json']) {
    await assert.rejects(callTool({}, 'graph', { docs: [{ name, doc: [] }, docs[1]] }), invalid(/must be a relative \.json path/), name);
  }
  await assert.rejects(callTool({}, 'graph', { docs: [docs[0], { ...docs[1], name: 'a.json' }] }), invalid(/"a\.json" is already the name/));
  await assert.rejects(callTool({}, 'graph', { docs, to: 'e.json' }), invalid(/to "e\.json" names no doc sent; did you mean "a\.json"\?/));
  await assert.rejects(callTool({}, 'graph', { docs, to: 'a.json', orphans: true }), invalid(/cannot be used together/));
  await assert.rejects(callTool({}, 'graph', { docs: [docs[0]] }), invalid(/2 to 50/));
  await assert.rejects(callTool({}, 'graph', { docs: [docs[0], { name: 'z.json', doc: 7 }] }), invalid(/docs\[1\]\.doc must be/));
});
