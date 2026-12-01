import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const paragraph = (id) => ({ id, type: 'paragraph', text: id });

test('concat sources give each input doc its index, title or null and its top-level block range', async () => {
  const a = { title: 'A', blocks: [paragraph('a1'), paragraph('a2')] };
  const b = { blocks: [] };
  const c = { title: 'C', blocks: [paragraph('c1'), paragraph('c2'), paragraph('a1')] };
  const reply = await callTool({}, 'concat', { docs: [a, b, c] });
  assert.equal(reply.isError, undefined);
  const { doc, sources } = reply.structuredContent;
  assert.deepEqual(sources, [
    { index: 0, title: 'A', from: 0, to: 2 },
    { index: 1, title: null, from: 2, to: 2 },
    { index: 2, title: 'C', from: 2, to: 5 },
  ]);
  // Slicing the joined blocks by each range gives that doc's blocks back, a renamed id aside.
  assert.deepEqual(doc.blocks.slice(sources[0].from, sources[0].to).map((x) => x.id), ['a1', 'a2']);
  assert.deepEqual(doc.blocks.slice(sources[1].from, sources[1].to), []);
  assert.deepEqual(doc.blocks.slice(sources[2].from, sources[2].to).map((x) => x.id), ['c1', 'c2', 'a1-2']);
});

test('a doc sent as a bare blocks array has title null', async () => {
  const reply = await callTool({}, 'concat', { docs: [[paragraph('x')], { title: 'Two', blocks: [paragraph('y')] }] });
  assert.deepEqual(reply.structuredContent.sources, [
    { index: 0, title: null, from: 0, to: 1 },
    { index: 1, title: 'Two', from: 1, to: 2 },
  ]);
});
