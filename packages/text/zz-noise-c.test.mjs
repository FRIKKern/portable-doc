// THROWAWAY (measurement only, never merged): raw-html-fuzz split shapes 1 and 7, their test window.
import { test } from 'node:test';
import { threadMicros } from '../../scripts/lib/thread-cpu.mjs';
import { fromMarkdown } from './index.js';
import { noise } from './test/growth-diag.mjs';

const shapes = [
  ['H1', (n) => 'w0x <script>[w1x<!-- </script> -->w2x](u) w3x</script> w4x '.repeat(n)],
  ['H7', (n) => 'w0x <script/>w1x <textarea/> <script> <!-- </script> --> w2x '.repeat(n)],
];
test('NOISE raw-html-fuzz shapes', (t) => {
  for (const [label, shape] of shapes) {
    const measure = (n) => {
      const source = shape(n);
      return threadMicros(() => fromMarkdown(source));
    };
    measure(1000);
    noise(t, label, measure, 2000, 8000, 15);
  }
});
