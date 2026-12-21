// E02, Enter inside a section. Replay the synced synthetic editor recording
// through apply_ops, checking every save because later replacements can hide
// a lost edit. This tests the receiving end, not key dispatch or Backspace.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from './index.js';

const recording = new URL('../editor/test-inputs/paper-editor/nested_split.json', import.meta.url);
const paragraph = (id, value) => ({ id, type: 'paragraph', content: value === '' ? [] : [{ type: 'text', value }] });

test('E02 nested Enter splits keep distinct ids and subsequent typing reaches the new half', { timeout: 5000 }, async (t) => {
  const sections = JSON.parse(readFileSync(recording, 'utf8')).scenes.filter((s) => s.scene === 'section');
  assert.equal(sections.length, 1);
  const [{ before, batches, client_after: client }] = sections;
  assert.deepEqual(batches.map((ops) => ops.map(({ op, id }) => [op, id])), [
    [['replace-block', 's-day']],
    [['replace-block', 's-day']],
    [['replace-block', 's-day']],
    [['patch-block', 'c-split-4']],
  ]);

  const original = paragraph('p-day', 'Left at six.');
  const fog = paragraph('c-split-1', 'Fog lifted.');
  const rain = [paragraph('c-split-2', ''), paragraph('c-split-3', 'Rain.')];
  const left = paragraph('p-day', 'Left');
  const saves = [
    [original, fog],
    [original, fog, ...rain],
    [left, paragraph('c-split-4', ' at six.'), fog, ...rain],
    [left, paragraph('c-split-4', 'Late at six.'), fog, ...rain],
  ];

  // Only the receiver has this sibling. Neither the recording nor a copy of
  // its final snapshot can stand in for a successful replay.
  const marker = { id: 'receiver', type: 'divider' };
  assert.ok(!client.some((block) => block.id === marker.id));
  // A text-only client and a structured client must see the same save at
  // the server boundary, even if a later replace-block hides an earlier loss.
  const [local, remote] = InMemoryTransport.createLinkedPair();
  const server = createServer({});
  const sdk = new Client({ name: 'e02', version: '0.0.0' });
  t.after(() => Promise.all([sdk.close(), server.close()]));
  await server.connect(remote);
  await sdk.connect(local);
  const send = t.mock.method(sdk, 'callTool');
  let doc = { blocks: [...before, structuredClone(marker)] };
  for (const [i, ops] of batches.entries()) {
    const reply = await sdk.callTool({ name: 'apply_ops', arguments: { doc, ops } });
    assert.equal(reply.isError, undefined, 'batch ' + i);
    const saved = reply.structuredContent;
    assert.equal(saved.ok, true);
    assert.deepEqual(saved.check, { ok: true });
    assert.deepEqual(saved.doc.blocks.at(-1), marker, 'receiver-only sibling');
    assert.deepEqual(saved.doc.blocks, [
      { id: 'h-trip', type: 'heading', level: 2, text: 'Trip' },
      { id: 's-day', type: 'section', title: 'Day one', blocks: [...saves[i], paragraph('p-two', 'Fog.')] },
      paragraph('p-after', 'Home.'),
      marker,
    ], 'saved block tree after batch ' + i);
    assert.deepEqual(JSON.parse(reply.content[0].text), saved, 'text save after batch ' + i);
    doc = saved.doc;
  }
  assert.equal(send.mock.callCount(), 4);
  assert.deepEqual(doc.blocks.slice(0, -1), client);
});
