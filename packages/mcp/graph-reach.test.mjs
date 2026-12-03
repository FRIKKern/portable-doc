// SPDX-License-Identifier: Apache-2.0
// The graph tool with from and max_depth: each doc's click depth and shortest path from a start doc,
// the docs no path reaches and those past max_depth, breadth-first over the graph's edges.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { reach } from './graph-reach.js';
import { callTool } from './tools.js';

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const linked = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });
const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });

// index → a by an address with an #anchor, a → b by a wikilink, b back to index; c links index but nothing links c.
const docs = [
  { name: 'index.json', doc: { title: 'Index', blocks: [linked('A', './a.json#start')] } },
  { name: 'a.json', doc: { title: 'A', blocks: [wiki('B')] } },
  { name: 'b.json', doc: { title: 'B', blocks: [linked('home', 'index.json')] } },
  { name: 'c.json', doc: { title: 'C', blocks: [para('loose'), linked('home', 'index.json')] } },
];
const call = async (args) => (await callTool({}, 'graph', { docs, ...args })).structuredContent;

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
  assert.deepEqual({ ...reply, reach: undefined }, { ...plain, reach: undefined }, 'from adds reach and leaves the map as it is');
  assert.equal(Object.hasOwn(plain, 'reach'), false);
});

test('without max_depth nothing is too deep; with root the orphans still follow root', async () => {
  const reply = await call({ from: 'index.json', root: 'index.json' });
  assert.deepEqual(reply.reach.too_deep, []);
  assert.deepEqual(reply.reach.unreachable, ['c.json']);
  assert.deepEqual(reply.orphans, ['c.json']);
  assert.deepEqual((await call({ from: 'c.json', max_depth: 2 })).reach, {
    depths: [
      { name: 'c.json', depth: 0, path: ['c.json'] },
      { name: 'index.json', depth: 1, path: ['c.json', 'index.json'] },
      { name: 'a.json', depth: 2, path: ['c.json', 'index.json', 'a.json'] },
      { name: 'b.json', depth: 3, path: ['c.json', 'index.json', 'a.json', 'b.json'] },
    ],
    unreachable: [],
    too_deep: ['b.json'],
  });
});

test('reach takes the shortest path and walks each doc once', () => {
  const edges = [{ from: 'x', to: 'y' }, { from: 'x', to: 'z' }, { from: 'y', to: 'z' }, { from: 'z', to: 'x' }, { from: 'x', to: 'y' }];
  assert.deepEqual(reach('x', edges), [
    { name: 'x', depth: 0, path: ['x'] },
    { name: 'y', depth: 1, path: ['x', 'y'] },
    { name: 'z', depth: 1, path: ['x', 'z'] },
  ]);
});

test('a from that names no doc is InvalidParams naming the closest; a bad max_depth or from with to or orphans is refused', async () => {
  await assert.rejects(call({ from: 'idx.json' }), invalid(/from "idx\.json" names no doc sent; did you mean "index\.json"\?/));
  await assert.rejects(call({ from: 'index.json', max_depth: 0 }), invalid(/max_depth/));
  await assert.rejects(call({ from: 'index.json', max_depth: 21 }), invalid(/max_depth/));
  await assert.rejects(call({ from: 'index.json', to: 'a.json' }), invalid(/from cannot be used with to/));
  await assert.rejects(call({ from: 'index.json', orphans: true }), invalid(/from cannot be used with orphans/));
});
