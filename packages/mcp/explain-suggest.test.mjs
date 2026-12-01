import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { explain } from './explain.js';
import { nearestType } from './explain-words.js';

const told = (doc) => explain(validate(doc).errors, doc).find((w) => w.code === 'unknown_block_type').text;

test('parapraph suggests paragraph', () => {
  const text = told({ blocks: [{ type: 'parapraph', text: 'x' }] });
  assert.match(text, /is not a PortableDoc block type\. Did you mean paragraph\? Refused when /);
  assert.match(told([{ type: 'parapraph', text: 'x' }]), /Did you mean paragraph\?/);
});

test('H2 suggests h2', () => {
  assert.match(told({ blocks: [{ type: 'H2', text: 'x' }] }), /Did you mean h2\?/);
  assert.equal(nearestType('PARAGRAPH'), 'paragraph');
});

test('zzzz suggests nothing', () => {
  assert.doesNotMatch(told({ blocks: [{ type: 'zzzz' }] }), /Did you mean/);
  // No doc, or a type that is not a string: today's text.
  const errors = validate({ blocks: [{ type: 'parapraph' }] }).errors;
  assert.doesNotMatch(explain(errors)[0].text, /Did you mean/);
  assert.doesNotMatch(told({ blocks: [{ type: 7 }] }), /Did you mean/);
});
