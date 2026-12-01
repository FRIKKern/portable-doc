import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { TOOLS, callTool } from './tools.js';

const paragraph = (id) => ({ id, type: 'paragraph', text: id });

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('concat is listed after stats, local, read-only and idempotent, and takes 2 to 20 docs', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'stats') + 1]?.name, 'concat');
  const tool = TOOLS.find((t) => t.name === 'concat');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['docs']);
  assert.equal(tool.inputSchema.properties.docs.minItems, 2);
  assert.equal(tool.inputSchema.properties.docs.maxItems, 20);
});

test('two docs sharing id intro give intro and intro-2, and validate passes', async () => {
  const a = { title: 'Harbour guide', meta: { lang: 'en' }, blocks: [paragraph('intro'), paragraph('tides')] };
  const b = { title: 'Fuel dock', blocks: [paragraph('intro'), paragraph('fuel')] };
  // Copying b's intro into a with append-block gives a doc validate refuses.
  assert.equal(validate({ blocks: [...a.blocks, b.blocks[0]] }).errors[0].code, 'duplicate_block_id');
  const reply = await callTool({}, 'concat', { docs: [a, b] });
  assert.equal(reply.isError, undefined);
  const { doc, renamed } = reply.structuredContent;
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  assert.equal(doc.title, 'Harbour guide');
  assert.deepEqual(doc.meta, { lang: 'en' });
  assert.deepEqual(doc.blocks.map((x) => x.id), ['intro', 'tides', 'intro-2', 'fuel']);
  assert.deepEqual(renamed, [{ from: 'intro', to: 'intro-2', path: '/blocks/2/id' }]);
  assert.deepEqual(validate(doc), { ok: true });
  // The docs sent are left as they were.
  assert.equal(b.blocks[0].id, 'intro');
});

test('a renamed id skips one used anywhere, and nested ids in list items and slots count', async () => {
  const a = [paragraph('x'), paragraph('x-2')];
  const b = { blocks: [{ type: 'list', items: [{ text: 'item', children: [paragraph('x')] }] }] };
  const c = { blocks: [{ type: 'card', slots: { media: [{ id: 'x', type: 'image', src: 'https://example.com/a.png' }] } }] };
  const { doc, renamed } = (await callTool({}, 'concat', { docs: [a, b, c] })).structuredContent;
  assert.equal(Object.hasOwn(doc, 'title'), false);
  assert.deepEqual(renamed, [
    { from: 'x', to: 'x-3', path: '/blocks/2/items/0/children/0/id' },
    { from: 'x', to: 'x-4', path: '/blocks/3/slots/media/0/id' },
  ]);
  assert.deepEqual(validate(doc), { ok: true });
});

test('docs with no shared ids give renamed: []', async () => {
  const { doc, renamed } = (await callTool({}, 'concat', { docs: [[paragraph('a')], [paragraph('b')]] })).structuredContent;
  assert.deepEqual(renamed, []);
  assert.deepEqual(doc, { blocks: [paragraph('a'), paragraph('b')] });
});

test('one doc is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'concat', { docs: [{ blocks: [] }] }), invalid(/docs must hold 2 to 20 docs, got 1$/));
  await assert.rejects(callTool({}, 'concat', { docs: Array.from({ length: 21 }, () => []) }), invalid(/got 21$/));
  await assert.rejects(callTool({}, 'concat', { docs: { blocks: [] } }), invalid(/docs must be an array of docs/));
});

test('a doc that is not a doc is InvalidParams naming its index', async () => {
  await assert.rejects(callTool({}, 'concat', { docs: [[], 'x'] }), invalid(/docs\[1\] must be an object with a blocks array, or a blocks array, got "x"$/));
  await assert.rejects(callTool({}, 'concat', { docs: [{ title: 'no blocks' }, []] }), invalid(/docs\[0\] must be .*got no blocks$/));
});
