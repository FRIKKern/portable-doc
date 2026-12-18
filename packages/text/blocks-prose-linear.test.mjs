// Plain text drops the line ends after a code or diagram source by a walk back from its end, not by
// /\n+$/, which retries from each break of a long run inside the source: a square on a hostile one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { proseHandlers } from './blocks-prose.js';
import { toPlainText } from './index.js';

const RUN = 100_000;
const source = `a${'\n'.repeat(RUN)}b`;

test('a diagram with a long run of line breaks inside writes as plain text in linear time', () => {
  const out = underBudget(250, () => toPlainText({ blocks: [{ type: 'diagram', source: `${source}\n\n\n` }] }));
  assert.equal(out, `${source}\n`);
});

test('the code handler drops only the line ends after a source with a long run inside, in linear time', () => {
  const ctx = { md: false, options: {} };
  const out = underBudget(250, () => proseHandlers.code({ type: 'code', value: `${source}\n\n\n` }, ctx));
  assert.equal(out, source);
});

test('the trailing line ends go, and nothing else does', () => {
  const ctx = { md: false, options: {} };
  assert.equal(proseHandlers.code({ type: 'code', value: '\n  x  \n\n' }, ctx), '\n  x  ');
  assert.equal(proseHandlers.code({ type: 'code', value: 'x\r\n' }, ctx), 'x\r');
  assert.equal(toPlainText({ blocks: [{ type: 'diagram', source: 'graph TD\n  A-->B\n\n' }] }), 'graph TD\n  A-->B\n');
});
