// SPDX-License-Identifier: Apache-2.0
// The URL-mask growth rows (201, 204, 205 in url-mask-grammar.test.mjs) read their ratio from pairs of runs
// (decision 0020). A pair cancels a slow spell on the runner only when the spell lasts through both runs, so a
// run far shorter than a spell reads noise, not growth: at 4 repeats row 205's small run took about 0.6 ms and
// failed its 6x bar once in CI on unchanged code. This holds every small run, warm, to at least half the CPU
// reference's time on the same machine (scripts/lib/cpu-reference.mjs), so the floor moves with the machine.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { referenceMs } from './lib/cpu-budget.mjs';
import { GROWTH_REPEATS, growthMeasures } from './lib/url-mask-growth.mjs';
import { hideShellSecrets } from '../packages/text/shell-secrets.js';
import { hideUrlPassword } from '../packages/text/url-secret.js';

test('each URL-mask growth run at its small size lasts long enough to time', () => {
  assert.ok(Number.isInteger(GROWTH_REPEATS) && GROWTH_REPEATS >= 32, 'growth runs repeat their work at least 32 times');
  const floor = referenceMs() * 1000 / 2;
  const measures = Object.entries(growthMeasures({ hideUrlPassword, hideShellSecrets }));
  assert.deepEqual(measures.map(([name]) => name), ['url', 'shell', 'json']);
  for (const [name, measure] of measures) {
    measure(1024);
    measure(256);
    const runs = [measure(256), measure(256), measure(256)].sort((a, b) => a - b);
    assert.ok(runs[1] >= floor, `${name}: the small run took ${Math.round(runs[1])} µs, under ${Math.round(floor)} µs`);
  }
});
