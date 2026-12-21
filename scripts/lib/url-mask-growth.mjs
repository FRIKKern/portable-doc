// SPDX-License-Identifier: Apache-2.0
// The growth runs of the URL-mask grammar test: rows 201, 204 and 205 of url-mask-grammar.test.mjs, through
// url-mask-activation.mjs. Kept apart so url-mask-growth-runs.test.mjs can time them without the grammar worker.
import assert from 'node:assert/strict';
import { growthRatio } from './growth-ratio.mjs';
import { threadMicros } from './thread-cpu.mjs';

// How many times each growth run repeats its work. Decision 0020's pairs cancel a slow spell on the runner only
// when the spell lasts through both runs of a pair. At 4 repeats the small JSON run took about 0.6 ms of CPU on a
// fast machine, so the two runs of a pair often met different moments: on linear code under load, single pairs
// read up to 7.6x, and row 205 failed once in CI on unchanged code. At 32 the small runs take several ms and the
// same pairs read at most 5.0x. Sizes (256 and 1024), the 4x step and the 6x bar do not change.
// At 32 the small JSON run sometimes fell just below half the CPU reference time on CI. Double the work
// at both sizes to give it room above the floor in scripts/url-mask-growth-runs.test.mjs.
export const GROWTH_REPEATS = 64;

// One run at size n: the reader GROWTH_REPEATS times, checked each time, in this thread's CPU microseconds.
function repeated(read, source, expected) {
  return threadMicros(() => {
    for (let i = 0; i < GROWTH_REPEATS; i++) assert.equal(read(source), expected);
  });
}

/** The three growth runs: URL query masks (row 201), shell commands (row 204) and JSON values (row 205). */
export function growthMeasures(api) {
  const head = 'https://h?%74oken=';
  const url = head + 'xyz', masked = head + '(hidden)';
  const input = '{"token":"xyz","ok":1}';
  return {
    url: n => repeated(api.hideUrlPassword, 'https://h?' + '%74oken=abc&'.repeat(n),
      'https://h?' + '%74oken=(hidden)&'.repeat(n)),
    shell: n => repeated(command => api.hideShellSecrets(command).text, ('curl ' + url + ' ').repeat(n),
      ('curl ' + masked + ' ').repeat(n)),
    json: n => repeated(api.hideUrlPassword, '[' + (input + ',').repeat(n) + '0]',
      '[' + '{"token":"(hidden)","ok":1},'.repeat(n) + '0]'),
  };
}

// Linear reads 4x for the 4x step, a square 16x; the bar is 6x.
export function linear(measure) {
  measure(256);
  const ratio = growthRatio(measure, 256, 1024);
  assert.ok(ratio > 0 && ratio <= 6);
}
