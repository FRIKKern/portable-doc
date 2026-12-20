// SPDX-License-Identifier: Apache-2.0
// Isolated sentinels for output paths that bypass synchronous JS hooks.
import { writeSync } from 'node:fs';
import { emitWarning } from 'node:process';
import { test } from 'node:test';
import { completeProbes, diagnose } from '../lib/url-mask-diagnostics.mjs';
import { protection } from '../lib/url-mask-checks.mjs';
import { draws } from '../lib/url-mask-grammar.mjs';

const bound = process.stderr.write.bind(process.stderr);
const mode = process.argv.at(-1);
const [draw] = draws(0x3653, 1);
await test('outer isolation', () => diagnose('seed 0x3653 case 0', d => {
  const input = d.password.join('');
  if (mode === 'bound') bound(input);
  else if (mode === 'named') emitWarning(input);
  else if (mode === 'native') writeSync(2, input);
  else if (mode === 'async') setImmediate(() => console.log(input));
  else if (mode === 'exit') process.exitCode = 1;
  else if (mode === 'I1' || mode === 'I2') {
    const sample = { source: input + '|', owners: [[0, input.length]], neighbours: [], separators: [] };
    protection(sample, sample.owners, { hidden: mode === 'I1' ? [] : [[0, input.length + 1]], shown: '' });
  }
}, draw, undefined, [0, 1]));
if (mode !== 'incomplete') completeProbes();
