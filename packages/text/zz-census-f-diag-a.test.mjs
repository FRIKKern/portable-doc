// SPDX-License-Identifier: Apache-2.0
// DIAG (throwaway, never merged): the long paragraph (shape 6) at the old and the new sizes.
import assert from 'node:assert/strict';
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

const at = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];

/** `readings` readings of the test's own method (warm at 1000, growthRatio(small, 4 * small)) on one shape. */
function rows(t, tag, index, small, readings) {
  const shape = SHAPES[index];
  const measure = (n) => {
    const source = shape(n);
    return threadMicros(() => fromMarkdown(source));
  };
  measure(1000);
  const all = [];
  const start = performance.now();
  for (let i = 0; i < readings; i++) all.push(growthRatio(measure, small, small * 4));
  const ms = (performance.now() - start) / readings;
  const s = [...all].sort((a, b) => a - b);
  const f = (x) => x.toFixed(2);
  const line = `NOISE|${tag}|shape ${index}|${small}->${small * 4}|n ${readings}|min ${f(s[0])}|median ${f(at(s, 0.5))}|p90 ${f(at(s, 0.9))}|p99 ${f(at(s, 0.99))}|max ${f(s.at(-1))}|>=6 ${all.filter((r) => r >= 6).length}|ms/reading ${Math.round(ms)}|all ${all.map(f).join(',')}`;
  t.diagnostic(line);
  console.log(line);
  assert.equal(all.length, readings);
}
import { test } from 'node:test';

test('NOISE census v2 F shape 6', (t) => {
  rows(t, process.env.DIAG_TAG ?? 'real', 6, 2000, 60);
  rows(t, process.env.DIAG_TAG ?? 'real', 6, 16000, 60);
});
