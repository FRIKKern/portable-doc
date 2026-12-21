// SPDX-License-Identifier: Apache-2.0
// fromDocBook cuts the white space that ends a programlisting in one pass. It cut it with /\s+$/, which tried again
// from every space of a run inside the code and scanned to the run's end each time: a square that took seconds on a
// listing holding 100,000 spaces between two words. Each case here reads under its budget, with the code it always had.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDocBook } from './docbook-import.js';

const N = 100_000;
const listing = (body, name = 'programlisting') => `<article><${name}>${body}</${name}></article>`;
const code = (xml) => fromDocBook(xml).doc.blocks.find((b) => b.type === 'code');

test('a listing with a long run of spaces inside it is read once, the run kept', () => {
  const run = ' '.repeat(N);
  const read = underBudget(100, () => code(listing(`a${run}b`)));
  assert.equal(read?.value, `a${run}b`);
});

test('a screen with a long run of tabs and line ends before its last word is read once, the run kept', () => {
  const run = '\t\n'.repeat(N / 2);
  const read = underBudget(100, () => code(listing(`a${run}b`, 'screen')));
  assert.equal(read?.value, `a${run}b`);
});

test('a long run of spaces that ends the listing is cut, as before', () => {
  const read = underBudget(100, () => code(listing(`a b${' '.repeat(N)}`)));
  assert.equal(read?.value, 'a b');
});

test('the white space that ends a listing goes as /\\s+$/ took it, every kind of it, and the rest stays', () => {
  // Tab, line ends, no-break space, em space, line separator, byte order mark: all \s, so all cut.
  assert.equal(code(listing('x = 1\t\n    ﻿\n'))?.value, 'x = 1');
  // A space inside the code and the indent of its first line stay.
  assert.equal(code(listing('\n  if (a)  b;\n    c;  \n'))?.value, '  if (a)  b;\n    c;');
  // A character that is not \s (a zero-width space) ends the code, so what is after it is all that goes.
  assert.equal(code(listing('y​  '))?.value, 'y​');
});
