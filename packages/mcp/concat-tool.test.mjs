import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { TOOLS, callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const para = (id) => ({ id, type: 'paragraph', content: text(id) });
const head = (id) => ({ id, type: 'heading', level: 2, content: text(id) });

const refused = async (args, pattern) => {
  await assert.rejects(callTool({}, 'concat', args), (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message));
};

test('concat is listed, local, read-only and idempotent, and takes docs', () => {
  const tool = TOOLS.find((t) => t.name === 'concat');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['docs']);
  assert.deepEqual([tool.inputSchema.properties.docs.minItems, tool.inputSchema.properties.docs.maxItems], [2, 20]);
});

test('two docs sharing id intro give intro and intro-2, and validate passes', async () => {
  const a = { title: 'Guide', meta: { owner: 'docs' }, blocks: [head('intro'), para('body')] };
  const b = { title: 'Other', blocks: [head('intro'), para('end')] };
  assert.equal(validate({ blocks: [...a.blocks, ...b.blocks] }).ok, false);
  const reply = await callTool({}, 'concat', { docs: [a, b] });
  assert.equal(reply.isError, undefined);
  const { doc, renamed } = reply.structuredContent;
  assert.deepEqual(doc.blocks.map((x) => x.id), ['intro', 'body', 'intro-2', 'end']);
  assert.deepEqual([doc.title, doc.meta], ['Guide', { owner: 'docs' }]);
  assert.deepEqual(renamed, [{ from: 'intro', to: 'intro-2', path: '/blocks/2' }]);
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  // The docs sent are left as they were.
  assert.equal(b.blocks[0].id, 'intro');
});

test('a nested list item child is renamed too, past an id another doc already holds', async () => {
  const a = [para('intro'), { id: 'plans', type: 'list', items: [{ content: text('Plans'), children: [para('price')] }] }];
  const b = { blocks: [para('intro-2'), { id: 'more', type: 'list', items: [{ content: text('More'), children: [para('price')] }] }, para('intro')] };
  const { doc, renamed } = (await callTool({}, 'concat', { docs: [a, b] })).structuredContent;
  assert.deepEqual(renamed, [
    { from: 'price', to: 'price-2', path: '/blocks/3/items/0/children/0' },
    { from: 'intro', to: 'intro-3', path: '/blocks/4' },
  ]);
  assert.equal(Object.hasOwn(doc, 'title'), false);
  assert.deepEqual(validate(doc), { ok: true });
});

test('one doc is InvalidParams', async () => {
  await refused({ docs: [{ blocks: [para('a')] }] }, /docs must be an array of 2 to 20 docs, got 1 doc$/);
  await refused({ docs: Array.from({ length: 21 }, () => []) }, /got 21 docs$/);
});

test('a doc that is not a doc is InvalidParams naming its index', async () => {
  await refused({ docs: [[], { title: 'x' }] }, /docs\[1\] must be an object with a blocks array, or a blocks array, got no blocks/);
  await refused({ docs: ['a', []] }, /docs\[0\] must be/);
});
