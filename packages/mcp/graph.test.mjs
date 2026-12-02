// The graph tool maps the docs sent as portable-doc graph --json maps the same docs written as files.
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

const text = (value) => ({ type: 'text', value });
const para = (content) => ({ type: 'paragraph', content });
const link = (href, words) => ({ type: 'link', href, children: [text(words)] });

// a links b (with an #anchor) and c; c links b by [[B title]]; b links itself (no edge); d links nothing, nothing links d.
const docs = [
  { name: 'a.json', doc: { title: 'Start', blocks: [para([link('./guide/b.json#install', 'setup')]), para([link('guide/c.json', 'more'), text(' or '), link('https://example.com/x.json', 'away')])] } },
  { name: 'guide/b.json', doc: { title: 'B title', blocks: [{ type: 'heading', level: 2, id: 'install', text: 'Install' }, para([link('./b.json#install', 'here')])] } },
  { name: 'guide/c.json', doc: { blocks: [para([text('See '), { type: 'wikilink', target: 'b title', children: [] }, text(' and '), link('../gone.json', 'old'), { type: 'wikilink', target: 'Nowhere', children: [] }])] } },
  { name: 'd.json', doc: { blocks: [para([text('Alone.')])] } },
];

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-graph-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
fs.mkdirSync(path.join(dir, 'guide'));
for (const { name, doc } of docs) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));

const named = (file) => path.relative(dir, file).split(path.sep).join('/');
async function cli(...extra) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  await main(['graph', ...docs.map((d) => path.join(dir, d.name)), '--json', ...extra], io);
  return JSON.parse(out);
}

const graph = async (args) => (await callTool({}, 'graph', { docs, ...args })).structuredContent;

test('graph comes after search, local, read-only and idempotent, and takes 2 to 50 docs', () => {
  const at = TOOLS.findIndex((t) => t.name === 'search');
  const tool = TOOLS[at + 1];
  assert.equal(tool.name, 'graph');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['docs']);
  assert.equal(tool.inputSchema.properties.docs.minItems, 2);
  assert.equal(tool.inputSchema.properties.docs.maxItems, 50);
});

test('four docs give three edges with kinds, backlinks, orphans and missing links, as graph --json does', async () => {
  const reply = await callTool({}, 'graph', { docs });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  const { edges, backlinks, orphans, missing } = reply.structuredContent;
  assert.deepEqual(edges, [
    { from: 'a.json', to: 'guide/b.json', path: '/blocks/0', kind: 'link' },
    { from: 'a.json', to: 'guide/c.json', path: '/blocks/1', kind: 'link' },
    { from: 'guide/c.json', to: 'guide/b.json', path: '/blocks/0', kind: 'wikilink' },
  ]);
  const files = await cli();
  assert.deepEqual(edges, files.edges.map((e) => ({ from: named(e.from), to: named(e.to), path: e.path, kind: e.href.startsWith('[[') ? 'wikilink' : 'link' })));
  assert.deepEqual(backlinks, { 'a.json': [], 'guide/b.json': ['a.json', 'guide/c.json'], 'guide/c.json': ['a.json'], 'd.json': [] });
  assert.deepEqual(orphans, ['a.json', 'd.json']);
  assert.deepEqual(orphans, (await cli('--orphans')).map(named));
  assert.deepEqual(missing, [
    { from: 'guide/c.json', href: '../gone.json', path: '/blocks/0', kind: 'link' },
    { from: 'guide/c.json', href: '[[Nowhere]]', path: '/blocks/0', kind: 'wikilink' },
  ]);
});

test('root is never an orphan: root a gives [d], root d gives [a], as --root-doc does', async () => {
  assert.deepEqual(await graph({ orphans: true, root: 'a.json' }), { orphans: ['d.json'] });
  assert.deepEqual(['d.json'], (await cli('--orphans', '--root-doc', path.join(dir, 'a.json'))).map(named));
  assert.deepEqual(await graph({ orphans: true, root: 'd.json' }), { orphans: ['a.json'] });
  assert.deepEqual(['a.json'], (await cli('--orphans', '--root-doc', path.join(dir, 'd.json'))).map(named));
  assert.deepEqual((await graph({ root: 'a.json' })).orphans, ['d.json']);
});

test('to gives the edges into one doc and its backlinks, as --to does; none for d', async () => {
  const b = await graph({ to: 'guide/b.json' });
  assert.deepEqual(b.backlinks, { 'guide/b.json': ['a.json', 'guide/c.json'] });
  assert.deepEqual(b.edges.map((e) => [e.from, e.path]), (await cli('--to', path.join(dir, 'guide/b.json'))).map((e) => [named(e.from), e.path]));
  assert.deepEqual(await graph({ to: 'd.json' }), { edges: [], backlinks: { 'd.json': [] } });
});

test('a name that is not a relative .json path, a name used twice, and a to or root not sent are InvalidParams naming it', async () => {
  for (const name of ['/abs.json', '../up.json', './a2.json', 'notes.md', 'a//b.json', 'c:\\x.json']) {
    await assert.rejects(callTool({}, 'graph', { docs: [{ name, doc: [] }, docs[3]] }), invalid(new RegExp(`docs\\[0\\]\\.name .*not a relative \\.json path`)), name);
  }
  await assert.rejects(callTool({}, 'graph', { docs: [docs[0], { ...docs[1], name: 'a.json' }] }), invalid(/docs\[1\]\.name "a\.json" is already the name/));
  await assert.rejects(graph({ to: 'guide/e.json' }), invalid(/to "guide\/e\.json" is not the name of a doc sent/));
  await assert.rejects(graph({ root: 'b.json' }), invalid(/root "b\.json" is not the name of a doc sent/));
  await assert.rejects(graph({ to: 'a.json', orphans: true }), invalid(/cannot be used together/));
  await assert.rejects(callTool({}, 'graph', { docs: [docs[0]] }), invalid(/2 to 50/));
  await assert.rejects(callTool({}, 'graph', { docs: [docs[0], { name: 'x.json', doc: 'no' }] }), invalid(/docs\[1\]\.doc must be/));
});
