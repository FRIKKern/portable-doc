// E07 at the editor's rebase decision and the CLI's apply boundary. Edit
// TipTap JSON against the visible baseline, then deliver a newer server run.
// Neither writer's snapshot alone contains the expected result. No browser,
// keystroke delivery, transport retries or conflict UI is exercised here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyOps } from '../packages/cli/ops/apply.js';
import { opsRebaseSafe } from '../packages/editor/src/canvas/run-diff-utils.js';
import { blockToTiptap, buildPatchBlockOp } from '../packages/editor/src/convert.js';

const paragraph = (id, value) => ({ id, type: 'paragraph', content: [{ type: 'text', value }] });

test('E07 local typing survives an independent remote edit but conflicting text blocks replay', { timeout: 5000 }, () => {
  const baseline = [paragraph('departure', 'Meet'), paragraph('arrival', 'Oslo')];
  const draft = blockToTiptap(baseline[0]);
  assert.equal(draft.content[0].content[0].text, 'Meet');
  draft.content[0].content[0].text += ' at noon';
  const ops = [buildPatchBlockOp(draft, baseline[0].id, baseline[0].type)];
  assert.deepEqual(ops, [{
    op: 'patch-block', id: 'departure', patch: { content: [{ type: 'text', value: 'Meet at noon' }] },
  }]);

  // The peer changed another paragraph and added metadata to this one.
  const remote = [
    { ...paragraph('departure', 'Meet'), audit: { revision: 2 } },
    paragraph('arrival', 'Bergen'),
  ];
  const received = structuredClone(remote);
  const conflict = structuredClone(remote);
  conflict[0].content[0].value = 'Meet at dawn';
  assert.equal(opsRebaseSafe(ops, baseline, conflict), false, 'hold a divergent edit for review');
  assert.equal(opsRebaseSafe(ops, baseline, [...remote].reverse()), false, 'hold a reordered run');
  assert.equal(opsRebaseSafe(ops, baseline, remote), true, 'allow independent changes');

  const saved = applyOps({ blocks: remote }, ops);
  assert.equal(saved.ok, true);
  assert.deepEqual(saved.value.blocks, [
    { ...paragraph('departure', 'Meet at noon'), audit: { revision: 2 } },
    paragraph('arrival', 'Bergen'),
  ], 'both authors survive');
  assert.equal(draft.content[0].content[0].text, 'Meet at noon', 'the local draft survives');
  assert.deepEqual(remote, received, 'the server input stays unchanged');
  assert.equal(conflict[0].content[0].value, 'Meet at dawn', 'the competing edit remains available for review');
});
