// SPDX-License-Identifier: Apache-2.0
// DIAG (throwaway, never merged): does the mutant reach shape 1, and what does census v2 F's method read on it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { growthRatio } from '../../scripts/lib/growth-ratio.mjs';
import { threadMicros } from '../../scripts/lib/thread-cpu.mjs';
import { fromMarkdown } from './index.js';

const shape = (n) => 'w0x <style>/**`</style>w1x` w2x '.repeat(n);

test('NOISE census v2 F shape 1 on the mutant', (t) => {
  globalThis.censusFMutantHits = 0;
  fromMarkdown(shape(100));
  const hits = globalThis.censusFMutantHits;
  const measure = (n) => {
    const source = shape(n);
    return threadMicros(() => fromMarkdown(source));
  };
  measure(1000);
  const rows = [2000, 8000].map((small) => `${small}->${small * 4} ${growthRatio(measure, small, small * 4).toFixed(2)}`);
  const line = `NOISE|mutant|shape 1|hits on 100 repetitions ${hits}|${rows.join('|')}`;
  t.diagnostic(line);
  console.log(line);
  assert.ok(hits > 0);
});
