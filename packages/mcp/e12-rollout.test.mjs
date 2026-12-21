// E12 “Upgrade with no downtime: a new version rolls out, old clients still save”.
// Replay the preserved Barkdown 1.21 and 1.22 saves on one live MCP session.
// Their recorded ops are byte-identical, so tag each save and add a synthetic
// heading change to the candidate alone. The last old save must retain it.
// This tests wire compatibility, not a deployment, durable storage or browser availability.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { createServer } from './index.js';

const capture = new URL('../../docs/images/journeys/barkdown--E12-replay.json', import.meta.url);
function batch(record, sha, digest, tag) {
  assert.equal(record.sourceCommit, sha);
  assert.equal(record.loaded.sha, sha);
  assert.equal(record.loaded.bundleSha256, digest);
  assert.equal(record.expectedBundleSha256, digest);
  assert.equal(record.ops.length, 1);
  const [{ seq, ops }] = record.ops;
  assert.equal(seq, 1);
  assert.equal(ops.length, 1);
  const marker = ops[0].patch.content.at(-1);
  assert.equal(marker.value, '. upgrade-replay-save');
  marker.value += tag;
  return ops;
}

function expected(tag, level, title) {
  return { blocks: [
    { type: 'heading', id: 'title', level, text: title },
    { type: 'paragraph', id: 's-paragraph', content: [
      { type: 'text', value: 'A body paragraph with ' },
      { type: 'text', value: 'bold emphasis', marks: [{ type: 'bold' }] },
      { type: 'text', value: ' inside it, ' },
      { type: 'text', value: 'a marked link', marks: [{ type: 'link', href: 'https://example.com/mark' }] },
      { type: 'text', value: ' and ' },
      { type: 'link', href: 'https://example.com/node', children: [{ type: 'text', value: 'a link node' }] },
      { type: 'text', value: '. upgrade-replay-save' + tag },
    ] },
  ] };
}

async function replay(t, fault = null) {
  const { baseline, candidate } = JSON.parse(readFileSync(capture, 'utf8'));
  const old = batch(baseline, 'cb84d693f189b6ec6705624f114d54ae8edcfced',
    '215e8a30efae8c0b196a7a521ee93d5020cd7209d910888d352b7971e6458fcf', ' old');
  const next = batch(candidate, '4c3da92cb152105b074637e6182feadc4026ff4c',
    'd4ea08e72dac5438143e982811e04e24fcbffe639d405d99187c1e141770ba0d', ' new');
  assert.strictEqual(next, candidate.ops[0].ops, 'candidate capture supplies the new batch');
  // The CLI README's apply_ops contract runs edits in order. The first patch
  // supplies the new title, the last wins on level. Neither can be dropped.
  next.push(
    { op: 'patch-block', id: 'title', patch: { text: 'Revised', level: 1 } },
    { op: 'patch-block', id: 'title', patch: { level: 3 } },
  );
  const late = structuredClone(old);
  late[0].patch.content.at(-1).value += ' again';
  let calls = 0;
  const register = Server.prototype.setRequestHandler;
  t.mock.method(Server.prototype, 'setRequestHandler', function (schema, handler) {
    return register.call(this, schema, (request, extra) => {
      if (request.method === 'tools/call' && request.params.name === 'apply_ops') {
        const args = request.params.arguments;
        calls++;
        if (calls === fault) args.ops = [];
        if (calls === 2 && fault === 'reverse batch') args.ops.reverse();
        if (calls === 3 && fault === 'discard state') args.doc = structuredClone(draft);
        if (calls === 2 && fault === 'baseline for candidate') {
          // Keep the new marker so only the missing heading edits can expose the swap.
          args.ops = structuredClone(old);
          args.ops[0].patch.content.at(-1).value = '. upgrade-replay-save new';
        }
      }
      return handler(request, extra);
    });
  });
  const server = createServer({});
  const client = new Client({ name: 'rollout-replay', version: '1' });
  const [front, back] = InMemoryTransport.createLinkedPair();
  const draft = { blocks: [
    { type: 'heading', id: 'title', level: 2, text: 'Notes' },
    { type: 'paragraph', id: 's-paragraph', content: [{ type: 'text', value: 'Draft' }] },
  ] };
  let doc = structuredClone(draft);
  try {
    await server.connect(back);
    await client.connect(front);
    const saves = [
      [old, expected(' old', 2, 'Notes')],
      [next, expected(' new', 3, 'Revised')],
      [late, expected(' old again', 3, 'Revised')],
    ];
    for (const [i, [ops, expectedDoc]] of saves.entries()) {
      const want = { ok: true, doc: expectedDoc, check: { ok: true } };
      assert.notDeepEqual(doc, want.doc);
      const reply = await client.callTool({ name: 'apply_ops', arguments: { doc, ops: structuredClone(ops) } });
      assert.equal(calls, i + 1);
      assert.equal(reply.isError, undefined);
      assert.deepEqual(reply.structuredContent, want, 'save ' + calls);
      assert.deepEqual(JSON.parse(reply.content[0].text), want);
      doc = reply.structuredContent.doc;
    }
    assert.equal(calls, 3);
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
}

test('E12 old, new, then old again on one server', { timeout: 5000 }, replay);
for (const drop of [1, 2, 3]) {
  test('E12 catches discarded save ' + drop, { timeout: 5000 }, async (t) => {
    await assert.rejects(replay(t, drop), { code: 'ERR_ASSERTION', message: new RegExp('^save ' + drop) });
  });
}

for (const [fault, save] of [['discard state', 3], ['baseline for candidate', 2], ['reverse batch', 2]]) {
  test('E12 catches ' + fault, { timeout: 5000 }, async (t) => {
    await assert.rejects(replay(t, fault), { code: 'ERR_ASSERTION', message: new RegExp('^save ' + save) });
  });
}
