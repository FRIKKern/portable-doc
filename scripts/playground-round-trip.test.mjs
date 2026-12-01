// The playground's Markdown tab, ticked Round-trip: the Markdown import reads back as the
// same blocks, and the blocks it could not keep.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown } from '@portable-doc/text';
import { outputsOf } from './playground/outputs.js';

test('outputsOf gives round-trip Markdown and lost blocks', () => {
  const plain = { blocks: [{ type: 'paragraph', content: 'Just words.' }] };
  const kept = outputsOf(plain);
  assert.deepEqual(kept.lost, []);
  assert.equal(kept.roundTrip, toMarkdown(plain, { mode: 'round-trip' }).markdown);
  assert.equal(kept.markdown, toMarkdown(plain));

  const doc = { blocks: [{ type: 'paragraph', content: 'Kept.' }, { type: 'no-such-block', id: 'w1' }] };
  const out = outputsOf(doc);
  assert.equal(out.lost.length, 1, JSON.stringify(out.lost));
  assert.equal(out.lost[0].path, '/blocks/1');
  assert.equal(out.lost[0].type, 'no-such-block');
  assert.equal(typeof out.lost[0].reason, 'string');
  assert.deepEqual(out.lost, toMarkdown(doc, { mode: 'round-trip' }).lost);
});
