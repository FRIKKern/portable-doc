import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { MAX_CONCAT, TOOLS, callTool } from './tools.js';

const p = (id, value = 'The tide turns at noon.') => ({ type: 'paragraph', id, content: [{ type: 'text', value }] });

test('concat is listed, local, read-only and idempotent, and takes docs alone', () => {
  const tool = TOOLS.find((t) => t.name === 'concat');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['docs']);
  assert.equal(tool.inputSchema.properties.docs.minItems, 2);
  assert.equal(tool.inputSchema.properties.docs.maxItems, MAX_CONCAT);
});

test('two docs sharing id intro give intro and intro-2, and validate passes', async () => {
  const a = { title: 'Harbour notes', meta: { lang: 'en' }, blocks: [p('intro'), p('tide')] };
  const b = { title: 'Other notes', blocks: [p('intro', 'Boats leave at dawn.')] };
  const joined = validate({ blocks: [...a.blocks, ...b.blocks] });
  assert.ok(joined.errors.some((e) => e.code === 'duplicate_block_id'));
  const reply = await callTool({}, 'concat', { docs: [a, b] });
  assert.equal(reply.isError, undefined);
  const { doc, renamed } = reply.structuredContent;
  assert.deepEqual(doc, { title: 'Harbour notes', meta: { lang: 'en' }, blocks: [p('intro'), p('tide'), p('intro-2', 'Boats leave at dawn.')] });
  assert.deepEqual(renamed, [{ from: 'intro', to: 'intro-2', path: '/blocks/2/id' }]);
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(b.blocks[0].id, 'intro', 'the docs given are not changed');
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
});

test('ids in list item children and slots count, and a new id skips one a block holds', async () => {
  const a = [p('intro'), p('intro-2')];
  const b = { blocks: [{ type: 'list', items: [{ content: [{ type: 'text', value: 'Ropes' }], children: [p('intro')] }] }] };
  const c = { blocks: [{ type: 'callout', title: 'Heads up', slots: { body: [p('intro')] } }] };
  const { doc, renamed } = (await callTool({}, 'concat', { docs: [a, b, c] })).structuredContent;
  assert.equal(Object.hasOwn(doc, 'title'), false);
  assert.deepEqual(renamed, [
    { from: 'intro', to: 'intro-3', path: '/blocks/2/items/0/children/0/id' },
    { from: 'intro', to: 'intro-4', path: '/blocks/3/slots/body/0/id' },
  ]);
  assert.equal(doc.blocks[2].items[0].children[0].id, 'intro-3');
  assert.equal(doc.blocks[3].slots.body[0].id, 'intro-4');
  assert.deepEqual(validate(doc), { ok: true });
});

test('docs with no shared id give renamed: []', async () => {
  const { doc, renamed } = (await callTool({}, 'concat', { docs: [[p('a')], [p('b')]] })).structuredContent;
  assert.deepEqual(doc, { blocks: [p('a'), p('b')] });
  assert.deepEqual(renamed, []);
});

test('one doc is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'concat', { docs: [{ blocks: [] }] }), (e) => e.code === ErrorCode.InvalidParams && /docs must hold 2 to 20 docs, got 1/.test(e.message));
  const many = Array.from({ length: MAX_CONCAT + 1 }, () => ({ blocks: [] }));
  await assert.rejects(callTool({}, 'concat', { docs: many }), (e) => e.code === ErrorCode.InvalidParams && /got 21/.test(e.message));
  await assert.rejects(callTool({}, 'concat', { docs: 'x' }), (e) => e.code === ErrorCode.InvalidParams && /docs must be an array/.test(e.message));
  await assert.rejects(callTool({}, 'concat', {}), (e) => e.code === ErrorCode.InvalidParams && /concat needs docs/.test(e.message));
});

test('a doc that is not a doc is InvalidParams naming its index', async () => {
  for (const bad of [5, null, {}, { blocks: 1 }]) {
    await assert.rejects(callTool({}, 'concat', { docs: [{ blocks: [] }, bad] }), (e) => e.code === ErrorCode.InvalidParams && /^docs\[1\] must be/.test(e.message));
  }
});
