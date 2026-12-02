// The graph tool maps which of the docs sent link to which, as portable-doc graph --json maps the same docs as files.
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
const link = (href, words) => ({ type: 'link', href, children: [{ type: 'text', value: words }] });
const wiki = (target) => ({ type: 'wikilink', target, children: [] });
// a links b by a relative address and c, in a folder, with an #anchor; c links b by its title; d links nothing and nothing links d.
const docs = [
  { name: 'a.json', doc: { title: 'A', blocks: [{ type: 'heading', level: 1, text: 'A' }, para([link('./b.json', 'see b')]), para([link('notes/c.json#top', 'and c')])] } },
  { name: 'b.json', doc: { title: 'B title', blocks: [para([{ type: 'text', value: 'Plain words.' }])] } },
  { name: 'notes/c.json', doc: { title: 'C', blocks: [{ type: 'heading', level: 2, id: 'top', text: 'Top' }, para([{ type: 'text', value: 'Back to ' }, wiki('B title')])] } },
  { name: 'd.json', doc: [para([{ type: 'text', value: 'Alone.' }])] },
];

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-graph-')));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
fs.mkdirSync(path.join(dir, 'notes'));
for (const { name, doc } of docs) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
const files = docs.map((d) => path.join(dir, d.name));
const named = (file) => path.relative(dir, file).split(path.sep).join('/');

async function cli(extra) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  await main(['graph', ...files, ...extra, '--json'], io);
  return JSON.parse(out);
}

const graph = async (args) => (await callTool({}, 'graph', args)).structuredContent;

test('graph comes after search, local, read-only and idempotent, and takes 2 to 50 docs', () => {
  const at = TOOLS.findIndex((t) => t.name === 'search');
  const tool = TOOLS[at + 1];
  assert.equal(tool.name, 'graph');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['docs']);
  assert.equal(tool.inputSchema.properties.docs.minItems, 2);
  assert.equal(tool.inputSchema.properties.docs.maxItems, 50);
});

test('four docs give three edges with their kinds, b backlinked by a and c, d the orphan, as graph --json gives them', async () => {
  const reply = await callTool({}, 'graph', { docs });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  const { edges, backlinks, orphans, missing } = reply.structuredContent;
  assert.deepEqual(edges.map((e) => [e.from, e.to, e.path, e.kind]), [
    ['a.json', 'b.json', '/blocks/1', 'link'],
    ['a.json', 'notes/c.json', '/blocks/2', 'link'],
    ['notes/c.json', 'b.json', '/blocks/1', 'wikilink'],
  ]);
  assert.deepEqual(backlinks, { 'a.json': [], 'b.json': ['a.json', 'notes/c.json'], 'notes/c.json': ['a.json'], 'd.json': [] });
  assert.deepEqual(orphans, ['a.json', 'd.json']);
  assert.deepEqual(missing, []);
  const rows = (await cli([])).edges.map((e) => ({ from: named(e.from), to: named(e.to), href: e.href, path: e.path, text: e.text }));
  assert.deepEqual(edges.map(({ kind, ...row }) => row), rows);
});

test('orphans: true gives [d] with root a, as --orphans --root-doc does, and [] for d with root d when d links the only other doc', async () => {
  assert.deepEqual(await graph({ docs, orphans: true, root: 'a.json' }), { orphans: ['d.json'] });
  assert.deepEqual((await cli(['--orphans', '--root-doc', path.join(dir, 'a.json')])).map(named), ['d.json']);
  const pair = [{ name: 'd.json', doc: [para([link('./e.json', 'e')])] }, { name: 'e.json', doc: [] }];
  assert.deepEqual(await graph({ docs: pair, orphans: true, root: 'd.json' }), { orphans: [] });
  assert.deepEqual(await graph({ docs: pair, orphans: true }), { orphans: ['d.json'] });
});

test('to gives the links into one doc, as --to does', async () => {
  const reply = await graph({ docs, to: 'b.json' });
  assert.deepEqual(reply.backlinks, { 'b.json': ['a.json', 'notes/c.json'] });
  const back = (await cli(['--to', path.join(dir, 'b.json')])).map((b) => ({ from: named(b.from), href: b.href, path: b.path, text: b.text }));
  assert.deepEqual(reply.edges.map(({ from, href, path: at, text }) => ({ from, href, path: at, text })), back);
  assert.deepEqual(reply.edges.map((e) => e.kind), ['link', 'wikilink']);
});

test('a .json link or wikilink to a name not among the docs is missing; a self-link and a web address are neither', async () => {
  const some = [
    { name: 'x.json', doc: [para([link('./gone.json#a', 'gone'), wiki('Nobody'), link('x.json', 'me'), link('https://example.com/y.json', 'web'), wiki('#here')])] },
    { name: 'y.json', doc: [] },
  ];
  const { edges, missing } = await graph({ docs: some });
  assert.deepEqual(edges, []);
  assert.deepEqual(missing, [
    { from: 'x.json', path: '/blocks/0', kind: 'link', href: './gone.json#a' },
    { from: 'x.json', path: '/blocks/0', kind: 'wikilink', href: '[[Nobody]]' },
  ]);
});

test('a name that is not a relative .json path, a name used twice, and an unknown to or root are InvalidParams naming them', async () => {
  const one = (name) => [{ name, doc: [] }, { name: 'ok.json', doc: [] }];
  for (const name of ['/abs.json', '../up.json', './a.json', 'a//b.json', 'a.md', 'a\\b.json', 'a.json#x']) {
    await assert.rejects(callTool({}, 'graph', { docs: one(name) }), (e) => e.code === ErrorCode.InvalidParams && e.message.includes(`docs[0].name ${JSON.stringify(name)} is not a relative .json path`), name);
  }
  await assert.rejects(callTool({}, 'graph', { docs: [{ name: 'a.json', doc: [] }, { name: 'a.json', doc: [] }] }), invalid(/docs\[1\]\.name "a\.json" is already the name/));
  await assert.rejects(callTool({}, 'graph', { docs, to: 'bb.json' }), invalid(/to "bb\.json" is not the name of a doc sent; did you mean "b\.json"/));
  await assert.rejects(callTool({}, 'graph', { docs, orphans: true, root: 'zzzzzz.json' }), invalid(/root "zzzzzz\.json" is not the name/));
  await assert.rejects(callTool({}, 'graph', { docs, to: 'b.json', orphans: true }), invalid(/cannot be used together/));
  await assert.rejects(callTool({}, 'graph', { docs: [docs[0]] }), invalid(/2 to 50/));
  await assert.rejects(callTool({}, 'graph', { docs: [{ name: 'a.json', doc: 'x' }, docs[1]] }), invalid(/docs\[0\]\.doc must be/));
});
