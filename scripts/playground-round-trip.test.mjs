// The playground's Markdown tab with Round-trip ticked: the Markdown import reads back as the
// same blocks, and each block it could not keep.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from '@portable-doc/text';
import { outputsOf } from './playground/outputs.js';

test('outputsOf gives round-trip Markdown and lost blocks', () => {
  const plain = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Just words.' }] }] };
  const kept = outputsOf(plain).roundTrip;
  assert.deepEqual(kept.lost, [], 'a plain paragraph is kept');
  assert.deepEqual(fromMarkdown(kept.markdown), plain.blocks, 'and import reads it back as the same block');

  // An unsafe link address: import drops it from Markdown and refuses it in a fence.
  const unsafe = { type: 'paragraph', id: 'bad', content: [{ type: 'link', href: 'javascript:alert(1)', children: [{ type: 'text', value: 'click' }] }] };
  const doc = { blocks: [plain.blocks[0], unsafe] };
  const out = outputsOf(doc);
  assert.deepEqual(out.roundTrip.lost, [{ path: '/blocks/1', id: 'bad', type: 'paragraph', reason: 'address' }]);
  assert.equal(out.roundTrip.markdown, toMarkdown(doc, { mode: 'round-trip' }).markdown);
  assert.equal(out.markdown, toMarkdown(doc), 'the readable Markdown is unchanged');
});
