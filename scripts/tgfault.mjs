// Measurement only: node scripts/tgfault.mjs <square|1.5|1> <shape>
import { readFileSync } from 'node:fs';
import { AGAIN, growthRatio } from './lib/growth-ratio.mjs';
import { threadMicros } from './lib/thread-cpu.mjs';
import { fromMarkdown } from '../packages/text/index.js';
const [, , fault, at] = process.argv;
const src = readFileSync(new URL('../packages/text/template-content.test.mjs', import.meta.url), 'utf8');
const a = src.indexOf('const shapes = [', src.indexOf('templates and early ends scale'));
const [shape, scale] = (0, eval)(src.slice(a + 15, src.indexOf('\n  ];', a) + 4))[at];
// Growth to the power of 1.5: a source 4 times as long is parsed twice, so it costs 8 times as much.
const times = (n) => (fault === '1.5' && n > 500 ? 2 : 1);
const measure = (n) => {
  const source = shape(n * scale);
  return threadMicros(() => {
    for (let i = 0; i < times(n); i++) fromMarkdown(source);
  });
};
measure(250);
const first = growthRatio(measure, 500, 2000);
const second = growthRatio(measure, 500, 2000, AGAIN);
console.error(`TGX ${fault} ${at} ${first.toFixed(3)} ${second.toFixed(3)}`);
