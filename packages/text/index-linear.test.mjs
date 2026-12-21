// SPDX-License-Identifier: Apache-2.0
// Plain text drops only the line ends that close a code, code-tabs or diff block (index.js renderBlocks), and it
// does so in linear time: a long run of line ends inside the block, here in a diff's file name, which its head
// line writes as it is, used to cost quadratic time in the /\n+$/ that dropped them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toPlainText } from './index.js';

test('a diff whose file name holds a long run of line ends is written whole, in linear time', () => {
  const run = '\n'.repeat(100_000);
  const doc = [{ type: 'diff', file: `a${run}b`, diff: '+x\n' }];
  const out = underBudget(250, () => toPlainText(doc));
  assert.equal(out, `a${run}b · +1 −0\n\n+x\n`);
});

test('the line ends that close an as-written block still go, and the ones inside it stay', () => {
  const doc = [
    { type: 'diff', file: 'a\n\n\nb', diff: '+x\n' },
    { type: 'paragraph', content: [{ type: 'text', value: 'after' }] },
  ];
  assert.equal(toPlainText(doc), 'a\n\n\nb · +1 −0\n\n+x\n\nafter\n');
});
