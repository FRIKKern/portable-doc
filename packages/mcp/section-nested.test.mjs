import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const para = (id) => ({ id, type: 'paragraph', content: text(id) });
const h2 = (id) => ({ id, type: 'heading', level: 2, content: text(id) });

const doc = {
  blocks: [
    { id: 'box', type: 'section', blocks: [h2('a'), para('pa'), h2('b'), para('pb')] },
    h2('top'),
    para('pt'),
    { id: 'tabs', type: 'tabs', tabs: [{ label: 'One', blocks: [para('lead'), { type: 'h3', content: text('Deep') }, para('pd')] }] },
  ],
};

const read = async (id) => (await callTool({}, 'section', { doc, id })).structuredContent;

test('a heading in a section reads among its own siblings, parent the list it sits in', async () => {
  const a = await read('a');
  assert.deepEqual(a.blocks, [h2('a'), para('pa')]);
  assert.deepEqual([a.from, a.to, a.next, a.parent], [0, 2, 'b', '/blocks/0/blocks']);
  // Its pointer and its anchor name it too; the last heading of the list runs to the list's end.
  assert.deepEqual(await read('/blocks/0/blocks/0'), a);
  assert.deepEqual(await read('#a'), a);
  const b = await read('b');
  assert.deepEqual([b.blocks, b.from, b.to, b.next, b.parent], [[h2('b'), para('pb')], 2, 4, null, '/blocks/0/blocks']);
});

test('a heading in a tab without an id: next and parent are pointers into that tab', async () => {
  const deep = await read('/blocks/3/tabs/0/blocks/1');
  assert.deepEqual([deep.from, deep.to, deep.next, deep.parent], [1, 3, null, '/blocks/3/tabs/0/blocks']);
  assert.deepEqual(await read('deep'), deep);
});

test('a top-level heading reads as before, parent /blocks', async () => {
  const top = await read('top');
  assert.deepEqual([top.blocks, top.from, top.to, top.next, top.parent], [doc.blocks.slice(1), 1, 4, null, '/blocks']);
});

test('an id in no list, or a nested block that is not a heading, is InvalidParams', async () => {
  const refused = (id, pattern) => assert.rejects(callTool({}, 'section', { doc, id }), (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message));
  await refused('nowhere', /no top-level block "nowhere"/);
  await refused('/blocks/0/blocks/9', /no top-level block/);
  await refused('/blocks/3/tabs/0', /no top-level block/);
  await refused('pa', /"pa" is a block of type "paragraph", not a heading/);
  await refused('/blocks/3/tabs/0/blocks/0', /is a block of type "paragraph", not a heading/);
});
