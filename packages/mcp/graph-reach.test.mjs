// SPDX-License-Identifier: Apache-2.0
// The graph tool with from and max_depth: each doc's click depth and shortest path from a start doc,
// the docs no path reaches and those past max_depth, as portable-doc graph --from --max-depth --json.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const linked = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });
const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });

// index → a by an address with an #anchor, a → b by a wikilink, b back to index; c links nothing and nothing links c.
const docs = [
  { name: 'index.json', doc: { title: 'Index', blocks: [linked('A', './a.json#start')] } },
  { name: 'a.json', doc: { title: 'A', blocks: [wiki('B')] } },
  { name: 'b.json', doc: { title: 'B', blocks: [linked('home', 'index.json')] } },
  { name: 'c.json', doc: { title: 'C', blocks: [para('loose')] } },
];
const call = async (args) => (await callTool({}, 'graph', { docs, ...args })).structuredContent;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'graph-reach-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function cli(args) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const status = await main(args, io);
  return { status, stdout };
}

test('from index with max_depth 1: depths with paths, c unreachable, b too deep with its path', async () => {
  const reply = await call({ from: 'index.json', max_depth: 1 });
  assert.deepEqual(reply.reach, {
    depths: [
      { name: 'index.json', depth: 0, path: ['index.json'] },
      { name: 'a.json', depth: 1, path: ['index.json', 'a.json'] },
      { name: 'b.json', depth: 2, path: ['index.json', 'a.json', 'b.json'] },
    ],
    unreachable: ['c.json'],
    too_deep: ['b.json'],
  });
  const plain = await call({});
  assert.equal(Object.hasOwn(plain, 'reach'), false);
  assert.deepEqual({ ...reply, reach: undefined }, { ...plain, reach: undefined }, 'from adds reach and leaves the map as it is');
  assert.deepEqual((await call({ from: 'index.json' })).reach.too_deep, [], 'without max_depth nothing is too deep');
});

test('the same docs as files: graph --from --max-depth --json gives the same depths, paths, beyond and unreachable', async () => {
  for (const { name, doc } of docs) fs.writeFileSync(path.join(tmp, name), JSON.stringify(doc));
  const files = docs.map((d) => path.join(tmp, d.name));
  const { status, stdout } = await cli(['graph', ...files, '--from', files[0], '--max-depth', '1', '--json']);
  assert.equal(status, 0, stdout);
  const base = (f) => path.relative(tmp, f).split(path.sep).join('/');
  const out = JSON.parse(stdout);
  const { reach } = await call({ from: 'index.json', max_depth: 1 });
  assert.deepEqual(reach.depths, out.rows.map((r) => ({ name: base(r.file), depth: r.depth, path: r.path.map(base) })));
  assert.deepEqual(reach.too_deep, out.beyond.map(base));
  assert.deepEqual(reach.unreachable, out.unreachable.map(base));
});

test('a from that names no doc is InvalidParams naming the closest; a bad max_depth or from with to or orphans is refused', async () => {
  await assert.rejects(call({ from: 'idx.json' }), invalid(/from "idx\.json" names no doc sent; did you mean "index\.json"\?/));
  await assert.rejects(call({ from: 'index.json', max_depth: 0 }), invalid(/max_depth/));
  await assert.rejects(call({ from: 'index.json', max_depth: 21 }), invalid(/max_depth/));
  await assert.rejects(call({ from: 'index.json', to: 'a.json' }), invalid(/from cannot be used with to/));
  await assert.rejects(call({ from: 'index.json', orphans: true }), invalid(/from cannot be used with orphans/));
});
