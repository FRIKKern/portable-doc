// toMoinMoin cut a code block's last line ends with /\n+$/. That regex tried again from each line end
// of a run inside the source and failed at the text after it, so a code block of one long run of blank
// lines took time squared: 80,000 of them took seconds. Now the line ends are cut in one walk back
// from the end. The text written is the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toMoinMoin } from './writers/moinmoin.js';

const code = (value, lang = 'js') => ({ blocks: [{ type: 'code', lang, value }] });

test('moinmoin: a code block loses only the line ends at its close, the blank lines inside it kept', () => {
  assert.equal(toMoinMoin(code('a\n\n\nb\n\n\n')), '{{{#!js\na\n\n\nb\n}}}\n');
  assert.equal(toMoinMoin(code('a')), '{{{#!js\na\n}}}\n');
  assert.equal(toMoinMoin(code('\n\n\n')), '');
});

test('moinmoin: a code block holding 100,000 blank lines is written in linear time', () => {
  const N = 100_000;
  const value = `a${'\n'.repeat(N)}b\n\n`;
  const out = underBudget(250, () => toMoinMoin(code(value)));
  assert.equal(out, `{{{#!js\na${'\n'.repeat(N)}b\n}}}\n`);
});
