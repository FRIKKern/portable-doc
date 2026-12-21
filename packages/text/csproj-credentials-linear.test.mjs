// SPDX-License-Identifier: Apache-2.0
// hideCredentials reads a long word once. Its scheme ([a-z][\w+.-]*://) was tried again at each letter of a run
// of scheme characters, and each try read the run to its end looking for ://: a square that took seconds on a
// 100,000-character property value or Include with no :// in it. A scheme now starts only at the run's first
// letter, the one start that could match. Each case here is under its budget, with the output it always had.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { HIDDEN, fromCsproj, hideCredentials } from './csproj-import.js';

const N = 50_000;

test('a long word of scheme characters with no :// is kept as written, under budget', () => {
  for (const word of ['a_'.repeat(N), 'a'.repeat(2 * N), 'a1.'.repeat(N), `${'a+'.repeat(N)}:/x@`]) {
    assert.equal(underBudget(100, () => hideCredentials(word)), word);
  }
});

test('a long property value and Include with no :// are read under budget, as written', () => {
  const value = 'a_'.repeat(N);
  const text = `<Project><PropertyGroup><Note>${value}</Note></PropertyGroup><ItemGroup><None Include="${value}" /></ItemGroup></Project>`;
  const { doc } = underBudget(250, () => fromCsproj(text));
  const cells = JSON.stringify(doc);
  assert.equal(cells.split(value).length - 1, 2);
  assert.ok(!cells.includes(HIDDEN));
});

test('a credential is still hidden from the first letter of its scheme, after any run before it', () => {
  assert.equal(hideCredentials('https://user:pw@host/x'), `https://${HIDDEN}@host/x`);
  assert.equal(hideCredentials('_9git+https://u@h'), `_9git+https://${HIDDEN}@h`);
  assert.equal(hideCredentials('1a.b://u@h c://v@h'), `1a.b://${HIDDEN}@h c://${HIDDEN}@h`);
  assert.equal(hideCredentials('x@y HTTP://u@h'), `x@y HTTP://${HIDDEN}@h`);
  assert.equal(hideCredentials('a1://u/p@h'), 'a1://u/p@h');
  assert.equal(hideCredentials('9://u@h'), '9://u@h');
});
