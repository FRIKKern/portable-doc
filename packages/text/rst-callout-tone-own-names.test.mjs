import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toRst } from './index.js';

const callout = (tone) => toRst({ blocks: [{ type: 'callout', tone, title: 'Care', text: 'Hi' }] }, { title: false });

test('toRst: a callout tone named like an inherited member is a note', () => {
  for (const tone of ['constructor', '__proto__', 'hasOwnProperty', 'valueOf', 'isPrototypeOf']) {
    assert.equal(callout(tone), '.. note::\n\n   **Care**\n\n   Hi\n', tone);
  }
});

test('toRst: the tones TONES names and Sphinx admonitions still map as before', () => {
  assert.match(callout('warn'), /^\.\. warning::/);
  assert.match(callout('critical'), /^\.\. danger::/);
  assert.match(callout('Tip'), /^\.\. tip::/);
  assert.match(callout('mystery'), /^\.\. note::/);
});
