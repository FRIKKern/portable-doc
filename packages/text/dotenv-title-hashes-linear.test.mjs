// fromDotenv: a ### section title's closing #s are cut in one pass from the end, so a title with a long
// run of # inside it, not at its end, reads in linear time and keeps its words as before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDotenv } from './dotenv-import.js';

const title = (line) => fromDotenv(`${line}\nA=1\n`).doc.blocks[0].content[0].value;

test('a section title loses its closing #s and the space after them, as before', () => {
  assert.equal(title('### Server ###'), 'Server');
  assert.equal(title('### Server ###   '), 'Server');
  assert.equal(title('### Server#'), 'Server');
  assert.equal(title('### Server'), 'Server');
  assert.equal(title('### Server \t'), 'Server');
  // A # inside the words stays: only the run at the end goes.
  assert.equal(title('### C# notes ##'), 'C# notes');
  assert.equal(title('### a # b'), 'a # b');
  assert.equal(title('### a ## b ##'), 'a ## b');
});

test('a title with a long run of # not at its end reads in linear time', () => {
  const n = 50_000;
  let got = '';
  underBudget(1_000, () => { got = title(`### Title ${'#'.repeat(n)}x`); });
  assert.equal(got, `Title ${'#'.repeat(n)}x`);
  underBudget(1_000, () => { got = title(`### Title ${'#'.repeat(n)}x${' '.repeat(n)}`); });
  assert.equal(got, `Title ${'#'.repeat(n)}x`);
  underBudget(1_000, () => { got = title(`### Title ${'# '.repeat(n)}x ##`); });
  assert.equal(got, `Title ${'# '.repeat(n)}x`);
});
