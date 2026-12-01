import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { TOOLS, callTool } from './tools.js';

const old = {
  title: 'Harbour notes',
  blocks: [
    { type: 'heading', level: 2, text: 'Harbour notes' },
    { type: 'paragraph', content: [{ type: 'text', value: 'The tide turns at noon.' }] },
  ],
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('upgrade is listed right after import_markdown, local, read-only and idempotent, and takes doc alone', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'import_markdown') + 1]?.name, 'upgrade');
  const tool = TOOLS.find((t) => t.name === 'upgrade');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc']);
});

test('upgrade tool moves a heading text to its current name', async () => {
  const reply = await callTool({}, 'upgrade', { doc: old });
  assert.equal(reply.isError, undefined);
  const out = reply.structuredContent;
  assert.deepEqual(out.doc, {
    title: 'Harbour notes',
    blocks: [{ type: 'heading', level: 2, content: [{ type: 'text', value: 'Harbour notes' }] }, old.blocks[1]],
  });
  assert.deepEqual(out.changes, [{ path: '/blocks/0', from: ['text'], to: ['content'] }]);
  assert.deepEqual(out.dropped, []);
  assert.equal(validate(out.doc).ok, true);
  assert.deepEqual(JSON.parse(reply.content[0].text), out);
  // The doc sent is left as it was.
  assert.equal(old.blocks[0].text, 'Harbour notes');
});

test('a value that loses to the current name is listed as dropped with its path, on a blocks array too', async () => {
  const out = (await callTool({}, 'upgrade', { doc: [{ type: 'code', code: 'old', value: 'new' }] })).structuredContent;
  assert.deepEqual(out.doc, [{ type: 'code', value: 'new' }]);
  assert.deepEqual(out.changes, [{ path: '/0', from: ['code'], to: [] }]);
  assert.deepEqual(out.dropped, [{ path: '/0/code', name: 'code', field: 'value' }]);
});

test('a doc with nothing old gives changes: [] and the doc unchanged', async () => {
  const doc = { blocks: [old.blocks[1], { type: 'code', lang: 'sh', value: 'echo moor' }] };
  const out = (await callTool({}, 'upgrade', { doc })).structuredContent;
  assert.deepEqual(out, { doc, changes: [], dropped: [] });
});

test('a doc that is not a doc, a missing doc or an extra argument is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'upgrade', { doc: 'x' }), invalid(/\bdoc must be an object with a blocks array, or a blocks array, got "x"$/));
  await assert.rejects(callTool({}, 'upgrade', { doc: { title: 'no blocks' } }), invalid(/got no blocks$/));
  await assert.rejects(callTool({}, 'upgrade', {}), invalid(/upgrade needs doc/));
  await assert.rejects(callTool({}, 'upgrade', { doc: old, a: 1 }), invalid(/upgrade takes no argument "a"; it takes doc/));
});
