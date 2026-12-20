// SPDX-License-Identifier: Apache-2.0
// DIAG (throwaway, never merged): census v2 F's shape 3 at 2000->8000, 4000->16000 and 8000->32000, interleaved.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { growthRatio } from '../../scripts/lib/growth-ratio.mjs';
import { threadMicros } from '../../scripts/lib/thread-cpu.mjs';
import { fromMarkdown } from './index.js';

const shape = (n) => 'a <style>`</style> b` c </style> d `e` '.repeat(n);
const at = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
const cpuMs = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };

test('NOISE census v2 F shape 3 (file a)', (t) => {
  const measure = (n) => {
    const source = shape(n);
    return threadMicros(() => fromMarkdown(source));
  };
  measure(1000);
  const sizes = [2000, 4000, 8000];
  const all = Object.fromEntries(sizes.map((s) => [s, []]));
  const spent = Object.fromEntries(sizes.map((s) => [s, 0]));
  for (let i = 0; i < 15; i++) {
    for (const small of sizes) {
      const before = cpuMs();
      all[small].push(growthRatio(measure, small, small * 4));
      spent[small] += cpuMs() - before;
    }
  }
  const f = (x) => x.toFixed(2);
  for (const small of sizes) {
    const r = all[small];
    const s = [...r].sort((a, b) => a - b);
    const line = `NOISE|a|shape 3|${small}->${small * 4}|n ${r.length}|min ${f(s[0])}|median ${f(at(s, 0.5))}|p90 ${f(at(s, 0.9))}|max ${f(s.at(-1))}|>=6 ${r.filter((v) => v >= 6).length}|>=5.5 ${r.filter((v) => v >= 5.5).length}|cpu ms/reading ${Math.round(spent[small] / r.length)}|all ${r.map(f).join(',')}`;
    t.diagnostic(line);
    console.log(line);
    assert.equal(r.length, 15);
  }
});
