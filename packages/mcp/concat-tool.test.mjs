import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { TOOLS, callTool } from './tools.js';

const a = { title: 'A', meta: { status: 'draft' }, blocks: [{ id: 'intro', type: 'paragraph', text: 'One.' }] };
const b = { title: 'B', blocks: [{ id: 'intro', type: 'paragraph', text: 'Two.' }] };

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('concat is listed right after diff, local, read-only and idempotent, and takes 2 to 20 docs', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'diff') + 1]?.name, 'concat');
  const tool = TOOLS.find((t) => t.name === 'concat');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['docs']);
  assert.equal(tool.inputSchema.properties.docs.minItems, 2);
  assert.equal(tool.inputSchema.properties.docs.maxItems, 20);
});

test('two docs sharing id intro give intro and intro-2, and validate passes', async () => {
  // Joined as they are, the docs repeat an id.
  assert.equal(validate({ blocks: [...a.blocks, ...b.blocks] }).errors[0].code, 'duplicate_block_id');
  const reply = await callTool({}, 'concat', { docs: [a, b] });
  assert.equal(reply.isError, undefined);
  const { doc, renamed } = reply.structuredContent;
  assert.deepEqual(doc, { title: 'A', meta: { status: 'draft' }, blocks: [a.blocks[0], { ...b.blocks[0], id: 'intro-2' }] });
  assert.deepEqual(renamed, [{ from: 'intro', to: 'intro-2', path: '/blocks/1' }]);
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  assert.equal(b.blocks[0].id, 'intro', 'the docs sent are not changed');
});

test('ids in nested blocks, slots and list item children are renamed, past a name already taken', async () => {
  const first = [{ id: 'intro', type: 'section', blocks: [{ id: 'x', type: 'paragraph', text: 'In a section.' }] }];
  const second = {
    blocks: [
      { id: 'x', type: 'list', items: [{ text: 'Item', children: [{ id: 'intro', type: 'paragraph', text: 'Under an item.' }] }] },
      { id: 'intro-2', type: 'callout', tone: 'info', text: 'Note.', slots: { body: [{ id: 'x', type: 'paragraph', text: 'In a slot.' }] } },
    ],
  };
  assert.equal(validate(first).ok, true);
  assert.equal(validate(second).ok, true);
  const { doc, renamed } = (await callTool({}, 'concat', { docs: [first, second] })).structuredContent;
  assert.deepEqual(Object.keys(doc), ['blocks'], 'a blocks array has no title or meta to keep');
  assert.deepEqual(renamed, [
    { from: 'x', to: 'x-2', path: '/blocks/1' },
    { from: 'intro', to: 'intro-3', path: '/blocks/1/items/0/children/0' },
    { from: 'x', to: 'x-3', path: '/blocks/2/slots/body/0' },
  ]);
  assert.equal(doc.blocks[2].id, 'intro-2');
  assert.equal(doc.blocks[1].items[0].children[0].id, 'intro-3');
  assert.equal(doc.blocks[2].slots.body[0].id, 'x-3');
  assert.deepEqual(validate(doc), { ok: true });
});

test('one doc is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'concat', { docs: [a] }), invalid(/docs holds 1 doc; concat joins 2 to 20$/));
  await assert.rejects(callTool({}, 'concat', { docs: Array(21).fill(a) }), invalid(/docs holds 21 docs; concat joins 2 to 20$/));
  await assert.rejects(callTool({}, 'concat', { docs: a }), invalid(/docs must be an array of 2 to 20 docs$/));
  await assert.rejects(callTool({}, 'concat', {}), invalid(/concat needs docs/));
});

test('a doc that is not a doc is InvalidParams naming its index', async () => {
  await assert.rejects(callTool({}, 'concat', { docs: [a, 'x'] }), invalid(/\bdocs\[1\] must be an object with a blocks array, or a blocks array, got "x"$/));
  await assert.rejects(callTool({}, 'concat', { docs: [{ title: 'no blocks' }, b] }), invalid(/\bdocs\[0\] must be an object with a blocks array, or a blocks array, got no blocks$/));
});
