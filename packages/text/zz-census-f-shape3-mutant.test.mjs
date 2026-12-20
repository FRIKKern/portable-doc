// SPDX-License-Identifier: Apache-2.0
// DIAG (throwaway, never merged): which of census v2 F's shapes the mutant reaches, and what shape 3 reads on it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { growthRatio } from '../../scripts/lib/growth-ratio.mjs';
import { threadMicros } from '../../scripts/lib/thread-cpu.mjs';
import { fromMarkdown } from './index.js';

const SHAPES = [
  (n) => 'w0x <style>/**`</style>w1x` w2x\n\n'.repeat(n),
  (n) => 'w0x <style>/**`</style>w1x` w2x '.repeat(n),
  (n) => 'a <style>`x</style> b '.repeat(n),
  (n) => 'a <style>`</style> b` c </style> d `e` '.repeat(n),
  (n) => 'w0x<style>~~```</style>w1x~~</style>\n\n'.repeat(n),
  (n) => '| a | b |\n| --- | --- |\n' + '| w0x <style>`</style> w1x` | w2x |\n'.repeat(n),
  (n) => `w0x <style>\`x${'</style> w1x '.repeat(n)}\` </style> w2x`,
];

test('NOISE census v2 F shapes on the mutant', (t) => {
  const hits = SHAPES.map((shape) => {
    globalThis.censusFMutantHits = 0;
    fromMarkdown(shape(100));
    return globalThis.censusFMutantHits;
  });
  const measure = (n) => {
    const source = SHAPES[3](n);
    return threadMicros(() => fromMarkdown(source));
  };
  measure(1000);
  const rows = [2000, 4000, 8000].map((small) => `${small}->${small * 4} ${growthRatio(measure, small, small * 4).toFixed(2)}`);
  const line = `NOISE|mutant|hits on 100 repetitions, shapes 0-6: ${hits.join(',')}|shape 3|${rows.join('|')}`;
  t.diagnostic(line);
  console.log(line);
  assert.ok(hits[3] > 0);
});
