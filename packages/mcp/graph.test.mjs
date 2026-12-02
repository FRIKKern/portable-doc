// The graph tool gives the edges, backlinks and orphans portable-doc graph --json gives for the same docs as files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const linked = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see ' }, { type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });
const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });

// a links b and c, c links b by its title, d links nothing and nothing links d.
const docs = [
  { name: 'a.json', doc: { title: 'A', blocks: [linked('B', './guide/b.json#install'), para('and'), linked('C', 'c.json'), linked('Gone', 'gone.json')] } },
  { name: 'guide/b.json', doc: { title: 'B title', blocks: [para('the setup')] } },
  { name: 'c.json', doc: { title: 'C', blocks: [para('first'), wiki('B title'), wiki('Nowhere'), linked('self', './c.json')] } },
  { name: 'd.json', doc: { title: 'D', blocks: [para('alone')] } },
];
const call = async (args) => (await callTool({}, 'graph', { docs, ...args })).structuredContent;

test('graph is listed after strings', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'strings') + 1]?.name, 'graph');
});

test('three edges with kinds, b backlinked by a and c, d the orphan, two missing links', async () => {
  const reply = await call({});
  assert.deepEqual(reply.edges, [
    { from: 'a.json', to: 'guide/b.json', path: '/blocks/0', kind: 'link' },
    { from: 'a.json', to: 'c.json', path: '/blocks/2', kind: 'link' },
    { from: 'c.json', to: 'guide/b.json', path: '/blocks/1', kind: 'wikilink' },
  ]);
  assert.deepEqual(reply.backlinks, { 'a.json': [], 'guide/b.json': ['a.json', 'c.json'], 'c.json': ['a.json'], 'd.json': [] });
  assert.deepEqual(reply.orphans, ['a.json', 'd.json']);
  assert.deepEqual(reply.missing, [
    { from: 'a.json', href: 'gone.json', path: '/blocks/3', kind: 'link' },
    { from: 'c.json', href: '[[Nowhere]]', path: '/blocks/2', kind: 'wikilink' },
  ]);
  assert.deepEqual(await call({ orphans: true, root: 'a.json' }), { orphans: ['d.json'] });
  assert.deepEqual(await call({ orphans: true, root: 'd.json' }), { orphans: ['a.json'] });
  const toB = await call({ to: 'guide/b.json' });
  assert.deepEqual(toB.backlinks, { 'guide/b.json': ['a.json', 'c.json'] });
  assert.deepEqual(toB.edges.map((e) => e.from), ['a.json', 'c.json']);
});

test('d has no backlinks; with root d and every other doc linked, nothing is an orphan', async () => {
  assert.deepEqual(await call({ to: 'd.json' }), { edges: [], backlinks: { 'd.json': [] } });
  const two = [docs[3], { name: 'index.json', doc: { blocks: [linked('D', './d.json')] } }];
  assert.deepEqual((await callTool({}, 'graph', { docs: [{ name: 'd.json', doc: { blocks: [linked('E', 'e.json')] } }, { name: 'e.json', doc: { blocks: [] } }], orphans: true, root: 'd.json' })).structuredContent, { orphans: [] });
  assert.deepEqual((await callTool({}, 'graph', { docs: two, orphans: true, root: 'index.json' })).structuredContent, { orphans: [] });
  const alone = [docs[3], { name: 'e.json', doc: { blocks: [para('no links')] } }];
  assert.deepEqual((await callTool({}, 'graph', { docs: alone, orphans: true, root: 'd.json' })).structuredContent, { orphans: ['e.json'] });
});

test('matches portable-doc graph --json on the same docs written as files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-graph-'));
  try {
    const files = docs.map(({ name, doc }) => {
      const file = path.join(dir, ...name.split('/'));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(doc));
      return file;
    });
    const rel = (f) => path.relative(dir, f).split(path.sep).join('/');
    const all = await cli(['graph', ...files, '--json']);
    assert.equal(all.status, 0, all.stderr);
    const reply = await call({});
    assert.deepEqual(reply.edges.map(({ from, to, path: at }) => ({ from, to, path: at })), JSON.parse(all.stdout).edges.map((e) => ({ from: rel(e.from), to: rel(e.to), path: e.path })));
    const orphans = await cli(['graph', ...files, '--orphans', '--json']);
    assert.deepEqual(reply.orphans, JSON.parse(orphans.stdout).map(rel));
    const rooted = await cli(['graph', ...files, '--orphans', '--root-doc', files[0], '--json']);
    assert.deepEqual((await call({ orphans: true, root: 'a.json' })).orphans, JSON.parse(rooted.stdout).map(rel));
    const back = await cli(['graph', ...files, '--to', files[1], '--json']);
    assert.deepEqual((await call({ to: 'guide/b.json' })).edges.map((e) => [e.from, e.path]), JSON.parse(back.stdout).map((b) => [rel(b.from), b.path]));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a name that is not a relative .json path, a repeated name or an unknown to is InvalidParams naming it', async () => {
  const two = (name) => [{ name, doc: { blocks: [] } }, docs[3]];
  for (const name of ['/abs.json', '../up.json', './a.json', 'a.md', 'https://x.test/a.json', 'a//b.json']) {
    await assert.rejects(callTool({}, 'graph', { docs: two(name) }), invalid(new RegExp(`docs\\[0\\]\\.name ${JSON.stringify(name).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')} is not a relative \\.json path`)));
  }
  await assert.rejects(callTool({}, 'graph', { docs: two('d.json') }), invalid(/docs\[1\]\.name "d\.json" is already the name/));
  await assert.rejects(call({ to: 'b.json' }), invalid(/to "b\.json" names no doc sent/));
  await assert.rejects(call({ to: 'c.json', orphans: true }), invalid(/to and orphans cannot be used together/));
  await assert.rejects(call({ root: 'z.json' }), invalid(/root "z\.json" names no doc sent/));
  await assert.rejects(callTool({}, 'graph', { docs: [docs[0]] }), invalid(/docs must be an array of 2 to 50/));
});
