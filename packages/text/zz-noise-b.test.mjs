// THROWAWAY (measurement only, never merged): template-content shapes 9 and 7, their test windows.
import { test } from 'node:test';
import { threadMicros } from '../../scripts/lib/thread-cpu.mjs';
import { fromMarkdown } from './index.js';
import { noise } from './test/growth-diag.mjs';

const shapes = [
  ['T9', (n) => `<div>\n${'<g ="> w1x <g a=b="> w2x <i title="x>y"> '.repeat(n)}\n</div>`, 8],
  ['T7', (n) => `<div>\n${'<!-- a --!> w1x <!--> w2x <!---> w3x '.repeat(n)}\n</div>`, 8],
];
test('NOISE template shapes B', (t) => {
  for (const [label, shape, scale] of shapes) {
    const measure = (n) => {
      const source = shape(n * scale);
      return threadMicros(() => fromMarkdown(source));
    };
    noise(t, label, measure, 500, 2000, 25);
  }
});
