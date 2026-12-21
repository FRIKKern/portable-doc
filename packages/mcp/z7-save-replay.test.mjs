// Z7: replay the synthetic paste/undo/redo flush from @portable-doc/editor
// 0.1.0-alpha.1, e0cd971aeb922103dd6c594a8a1dc40b67942b98,
// packages/editor/test-inputs/paper-editor/paste-redo-ops.json. Keep the old
// payload here so a later editor sync cannot silently update the sender.
// This checks today's MCP apply_ops boundary, not browser history, durable
// storage, a rolling deployment or compatibility of every editor operation.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { createServer } from './index.js';

const oldBatch = [{
  op: 'patch-block',
  id: 'paragraph-1',
  patch: {
    content: [
      { type: 'text', value: 'Start ' },
      { type: 'strong', children: [{ type: 'text', value: 'Bold' }] },
      { type: 'text', value: ' and ' },
      { type: 'em', children: [{ type: 'text', value: 'italic' }] },
    ],
  },
}];

async function replay() {
  const doc = {
    title: 'Journal',
    blocks: [
      { id: 'before', type: 'heading', level: 2, text: 'Notes' },
      { id: 'paragraph-1', type: 'paragraph', qa: { keep: 'host' }, content: [{ type: 'text', value: 'Start ' }] },
      { id: 'after', type: 'paragraph', text: 'Leave this alone.' },
    ],
  };
  // An independent snapshot also catches an in-place change to a neighbour.
  const expected = structuredClone(doc);
  expected.blocks[1].content = [
    { type: 'text', value: 'Start ' },
    { type: 'strong', children: [{ type: 'text', value: 'Bold' }] },
    { type: 'text', value: ' and ' },
    { type: 'em', children: [{ type: 'text', value: 'italic' }] },
  ];
  assert.equal(oldBatch.length, 1);
  assert.notDeepEqual(doc, expected);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createServer({});
  const client = new Client({ name: 'save-replay', version: '0.1.0-alpha.1' });
  let reply;
  try {
    await server.connect(serverSide);
    await client.connect(clientSide);
    reply = await client.callTool({ name: 'apply_ops', arguments: { doc, ops: oldBatch } });
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
  assert.equal(reply.isError, undefined);
  const saved = { ok: true, doc: expected, check: { ok: true } };
  assert.deepEqual(reply.structuredContent, saved, 'structured save');
  assert.deepEqual(JSON.parse(reply.content[0].text), saved, 'text save');
}

test('Z7 apply_ops accepts an alpha.1 editor save and preserves newer host data', { timeout: 5000 }, replay);

// Wrap the real server handler for this test only. The original request and
// frozen historical input must stay intact even when the server drops a patch.
test('Z7 replay rejects a server that discards patch-block', { timeout: 5000 }, async (t) => {
  const register = Server.prototype.setRequestHandler;
  let dropped = 0;
  t.mock.method(Server.prototype, 'setRequestHandler', function (schema, handler) {
    return register.call(this, schema, (request, extra) => {
      if (request.method !== 'tools/call' || request.params.name !== 'apply_ops') return handler(request, extra);
      const args = request.params.arguments;
      const ops = args.ops.filter((op) => op.op !== 'patch-block');
      dropped += args.ops.length - ops.length;
      return handler({ ...request, params: { ...request.params, arguments: { ...args, ops } } }, extra);
    });
  });
  await assert.rejects(replay, { code: 'ERR_ASSERTION', message: /structured save/ });
  assert.equal(dropped, 1);
});
