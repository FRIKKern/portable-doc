// Measurement only, never merged.
import { readFileSync } from 'node:fs';
import { threadMicros } from './lib/thread-cpu.mjs';
import { growthRatio } from './lib/growth-ratio.mjs';
import { fromMarkdown } from '../packages/text/index.js';
const id = process.argv[2];
const src = readFileSync(new URL('../packages/text/template-content.test.mjs', import.meta.url), 'utf8');
const a = src.indexOf('const shapes = [', src.indexOf('templates and early ends scale'));
const shapes = (0, eval)(src.slice(a + 15, src.indexOf('\n  ];', a) + 4));
const run = (s) => threadMicros(() => fromMarkdown(s));
const read = (i, scale) => { const [f] = shapes[i]; const m = (n) => run(f(n * scale)); m(250); return growthRatio(m, 500, 2000); };
const end = Date.now() + 19 * 60_000;
for (let rep = 0; rep < 40 && Date.now() < end; rep++) {
  for (let i = 0; i < shapes.length; i++) console.log(`TG now ${id} ${i} ${shapes[i][1]} ${read(i, shapes[i][1]).toFixed(3)}`);
  for (const [i, scale] of [[5, 16], [6, 32], [7, 16], [7, 32], [7, 64], [7, 128], [8, 32], [9, 16]]) console.log(`TG more ${id} ${i} ${scale} ${read(i, scale).toFixed(3)}`);
}
if (id === '0') for (const [i, [f]] of shapes.entries()) for (const n of [500, 1000, 2000, 4000, 8000, 16000, 32000, 64000, 128000]) {
  if (n * f(1).length > 6e6) continue;
  const t = [];
  for (let k = 0; k < 7; k++) t.push(run(f(n)));
  t.sort((x, y) => x - y);
  console.log(`TG curve ${i} ${n} ${(t[3] / n).toFixed(3)} ${(t[0] / n).toFixed(3)} ${(t[6] / n).toFixed(3)}`);
}
