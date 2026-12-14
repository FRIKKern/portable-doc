// THROWAWAY (measurement only, never merged): template-content shapes 1 and 4, their test windows.
import { test } from 'node:test';
import { threadMicros } from '../../scripts/lib/thread-cpu.mjs';
import { fromMarkdown } from './index.js';
import { gcWorks, noise } from './test/growth-diag.mjs';

const shapes = [
  ['T1', (n) => `w0x ${'<template>w1x</template> w2x [a](u) *e* '.repeat(n)}`, 1],
  ['T4', (n) => `<div>\n${'<template><b title="a>b">w1x</b></template> w2x '.repeat(n)}\n</div>`, 8],
];
test('NOISE template shapes A', (t) => {
  t.diagnostic(`NOISE gc exposed: ${gcWorks()}`);
  for (const [label, shape, scale] of shapes) {
    const measure = (n) => {
      const source = shape(n * scale);
      return threadMicros(() => fromMarkdown(source));
    };
    noise(t, label, measure, 500, 2000, 15);
  }
});
