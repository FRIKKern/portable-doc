// E08 at the testing-ground host. Pause the first fold as hosts/run.mjs
// does, then queue a second writer. Check both intermediate documents and
// who receives each acknowledgement. This simulates delayed saves, not a
// network disconnect, durable storage, reload or browser input.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createFakeHost } from '../packages/editor/src/testing-ground/fake-host.mjs';
import { referenceFold } from '../packages/editor/src/testing-ground/fold.mjs';

function writer(host, acknowledgements) {
  const canvas = new EventTarget();
  const calls = [];
  for (const method of ['identifyOpsRequest', 'applyServerBlocks', 'discardInflightOps']) {
    canvas[method] = (...args) => calls.push([method, ...structuredClone(args)]);
  }
  canvas.acknowledgeOps = (seq, ok) => {
    acknowledgements.push([seq, structuredClone(host.saved)]);
    calls.push(['acknowledgeOps', seq, ok]);
  };
  host.attach(canvas);
  // EMBED-CONTRACT: without opt-in the canvas does not send a sequence.
  assert.equal(canvas.acknowledgedSaves, true, 'sender opted into acknowledged saves');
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

async function reconnect(t, create = createFakeHost, fold = referenceFold) {
  const applied = t.mock.method(referenceFold, 'apply');
  const acknowledgements = [];
  const gate = Promise.withResolvers();
  const started = [];
  const host = create({
    blocks: blocks('Oslo', 'Bergen'),
    fold: {
      async apply(before, ops) {
        started.push(ops.map((op) => op.id));
        if (started.length === 1) await gate.promise;
        return fold.apply(before, ops);
      },
    },
    onChange() {},
  });
  const a = writer(host, acknowledgements);
  const b = writer(host, acknowledgements);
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
  assert.equal(applied.mock.callCount(), 2, 'two real reference folds');
  const first = blocks('Moss', 'Bergen');
  const both = blocks('Moss', 'Voss');
  const from = [{ op: 'patch-block', id: 'from', patch: { text: 'Moss' } }];
  const to = [{ op: 'patch-block', id: 'to', patch: { text: 'Voss' } }];
  assert.deepEqual(applied.mock.calls.map((call) => call.arguments), [
    [blocks('Oslo', 'Bergen'), from],
    [first, to],
  ], 'real fold inputs');
  assert.deepEqual(host.batches.map(({ seq, ops, answer }) => [seq, ops, answer]), [
    [17, from, { ok: true }],
    [42, to, { ok: true }],
  ], 'literal operation log');
  assert.deepEqual(acknowledgements, [[17, first], [42, both]], 'saved at acknowledgement');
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
}

test('E08 reconnect drains two pending edits in order and acknowledges each sender once', { timeout: 5000 }, reconnect);

// The synced host is self-contained. Mutate its source in memory only, and
// require each fault to fail at the intended assertion.
async function mutatedHost(change) {
  const source = readFileSync(new URL('../packages/editor/src/testing-ground/fake-host.mjs', import.meta.url), 'utf8');
  const mutated = change(source);
  assert.notEqual(mutated, source, 'host mutation applied');
  return (await import('data:text/javascript,' + encodeURIComponent(mutated))).createFakeHost;
}

test('E08 rejects success before the host write', { timeout: 5000 }, async (t) => {
  const late = await mutatedHost((source) => source
    .replace('host.saved = structuredClone(await', 'const next = structuredClone(await')
    .replace('canvas.applyServerBlocks(structuredClone(host.saved)', 'canvas.applyServerBlocks(structuredClone(next)')
    .replace('canvas.acknowledgeOps(seq, true);', '$& await new Promise(resolve => setImmediate(resolve)); host.saved = next;'));
  await assert.rejects(reconnect(t, late), { code: 'ERR_ASSERTION', message: /saved at acknowledgement/ });
});

test('E08 rejects canned documents without a real fold', { timeout: 5000 }, async (t) => {
  const copies = [blocks('Moss', 'Bergen'), blocks('Moss', 'Voss')];
  await assert.rejects(reconnect(t, createFakeHost, { apply: () => copies.shift() }),
    { code: 'ERR_ASSERTION', message: /two real reference folds/ });
});

test('E08 rejects batches that omit their operations', { timeout: 5000 }, async (t) => {
  const empty = await mutatedHost((source) => source.replace('ops: structuredClone(ops)', 'ops: []'));
  await assert.rejects(reconnect(t, empty), { code: 'ERR_ASSERTION', message: /literal operation log/ });
});
