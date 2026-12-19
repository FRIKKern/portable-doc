// SPDX-License-Identifier: Apache-2.0
// Haddock reads \ escapes inside @monospace@ as it does outside, so fromHaddock gives a code run its
// characters without the \ before each: toHaddock writes a*b in code as @a\*b@, and it reads back as
// a*b. An escaped \ before the closing @ (@a\\@) still closes the run.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromHaddock } from './haddock-import.js';
import { toHaddock } from './writers/haddock.js';

const code = (value) => ({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'run ' }, { type: 'text', value, marks: ['code'] }, { type: 'text', value: ' now' }] }] });
const back = (src) => fromHaddock(src).doc.blocks;

test('@monospace@ drops the \\ before each escaped character', () => {
  assert.deepEqual(back('Use @a\\*b \\/usr\\/bin\\/ \\<tag\\>@ here.\n'), [
    { type: 'paragraph', content: [{ type: 'text', value: 'Use ' }, { type: 'code', value: 'a*b /usr/bin/ <tag>' }, { type: 'text', value: ' here.' }] },
  ]);
});

test('an escaped \\ before the closing @ still closes the run, and an escaped @ does not', () => {
  assert.deepEqual(back('x @a\\\\@ y\n'), [{ type: 'paragraph', content: [{ type: 'text', value: 'x ' }, { type: 'code', value: 'a\\' }, { type: 'text', value: ' y' }] }]);
  assert.deepEqual(back('x @\\@a\\@@ y\n'), [{ type: 'paragraph', content: [{ type: 'text', value: 'x ' }, { type: 'code', value: '@a@' }, { type: 'text', value: ' y' }] }]);
});

test('code runs written by toHaddock read back as written', () => {
  for (const value of ['a*b', '__init__', '/usr/bin/', '[x]', '<tag>', '"q"', "it's", '@a@', '\\b\\', 'C:\\dir\\', '#id#', 'a|b', '&amp;']) {
    const src = toHaddock(code(value));
    assert.deepEqual(back(src), [{ type: 'paragraph', content: [{ type: 'text', value: 'run ' }, { type: 'code', value }, { type: 'text', value: ' now' }] }], `${JSON.stringify(value)} written as ${JSON.stringify(src)}`);
  }
});
