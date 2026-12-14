// THROWAWAY (measurement only, never merged): raw-html-fuzz split shape 1, their test window.
import { test } from 'node:test';
import { threadMicros } from '../../scripts/lib/thread-cpu.mjs';
import { fromMarkdown } from './index.js';
import { noise } from './test/growth-diag.mjs';

const shapes = [
  ['H1', (n) => 'w0x <script>[w1x<!-- </script> -->w2x](u) w3x</script> w4x '.repeat(n)],
];
test('NOISE raw-html-fuzz shape 1', (t) => {
  for (const [label, shape] of shapes) {
    const measure = (n) => {
      const source = shape(n);
      return threadMicros(() => fromMarkdown(source));
    };
    measure(1000);
    noise(t, label, measure, 2000, 8000, 12);
  }
});
