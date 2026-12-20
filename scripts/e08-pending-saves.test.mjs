// E08 at the testing-ground host. Pause the first fold as hosts/run.mjs
// does, then queue a second writer. Check both intermediate documents and
// who receives each acknowledgement. This simulates delayed saves, not a
// network disconnect, durable storage, reload or browser input.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createFakeHost } from '../packages/editor/src/testing-ground/fake-host.mjs';
import { referenceFold } from '../packages/editor/src/testing-ground/fold.mjs';

function writer(host) {
  const canvas = new EventTarget();
  const calls = [];
  for (const method of ['identifyOpsRequest', 'applyServerBlocks', 'acknowledgeOps', 'discardInflightOps']) {
    canvas[method] = (...args) => calls.push([method, ...structuredClone(args)]);
  }
  host.attach(canvas);
  return {
    calls,
    send(seq, id, text) {
      const ops = [{ op: 'patch-block', id, patch: { text } }];
      canvas.dispatchEvent(new CustomEvent('bp-canvas-ops', { detail: { seq, ops } }));
    },
  };
}

const blocks = (from, to) => [
  { type: 'paragraph', id: 'from', text: from },
  { type: 'paragraph', id: 'to', text: to },
];

test('E08 reconnect drains two pending edits in order and acknowledges each sender once', { timeout: 5000 }, async () => {
  const gate = Promise.withResolvers();
  const started = [];
  const host = createFakeHost({
    blocks: blocks('Oslo', 'Bergen'),
    fold: {
      async apply(before, ops) {
        started.push(ops.map((op) => op.id));
        if (started.length === 1) await gate.promise;
        return referenceFold.apply(before, ops);
      },
    },
    onChange() {},
  });
  const a = writer(host);
  const b = writer(host);
  a.send(17, 'from', 'Moss');
  b.send(42, 'to', 'Voss');
  let drained = false;
  const idle = host.idle().then(() => { drained = true; });
  await setImmediate(); // Let any unguarded second fold or early acknowledgement run.
  assert.equal(drained, false, 'idle waits for pending saves');
  assert.equal(host.busy, true);
  assert.deepEqual(started, [['from']], 'second edit waits');
  assert.deepEqual(host.saved, blocks('Oslo', 'Bergen'), 'no early write');
  assert.deepEqual(a.calls, [['identifyOpsRequest', 17, 'tg-1']]);
  assert.deepEqual(b.calls, [['identifyOpsRequest', 42, 'tg-2']]);

  gate.resolve();
  await idle;
  assert.equal(host.busy, false);
  assert.deepEqual(host.refusals, []);
  assert.deepEqual(started, [['from'], ['to']]);
  assert.deepEqual(host.batches.map(({ seq, answer }) => [seq, answer]), [[17, { ok: true }], [42, { ok: true }]]);
  const first = blocks('Moss', 'Bergen');
  const both = blocks('Moss', 'Voss');
  assert.deepEqual(host.saved, both, 'both edits persisted in the host');
  assert.deepEqual(a.calls, [
    ['identifyOpsRequest', 17, 'tg-1'],
    ['applyServerBlocks', first, { mode: 'own', requestId: 'tg-1' }],
    ['acknowledgeOps', 17, true],
    ['applyServerBlocks', both],
  ], 'first writer');
  assert.deepEqual(b.calls, [
    ['identifyOpsRequest', 42, 'tg-2'],
    ['applyServerBlocks', first],
    ['applyServerBlocks', both, { mode: 'own', requestId: 'tg-2' }],
    ['acknowledgeOps', 42, true],
  ], 'second writer');
});
