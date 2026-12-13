// Pins the yardstick every CPU budget is scaled by (scripts/lib/cpu-budget.mjs, decision 0019). REFERENCE is
// fixed work (scripts/lib/cpu-reference.mjs) and REFERENCE_MS its time on the Studio, where the budgets are set.
// A budget then means the same number of REFERENCE runs on every machine, as long as two things hold: REFERENCE
// does not change without REFERENCE_MS (the first test), and the code under test costs the same number of
// REFERENCE runs on every machine (the second, which runs wherever the check runs: the Studio and GitHub's ubuntu).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { MAX_SLOWDOWN, REFERENCE_MS, referenceMs } from './lib/cpu-budget.mjs';
import { reference } from './lib/cpu-reference.mjs';
import { threadMicros } from './lib/thread-cpu.mjs';

// cpu-reference.mjs's bytes (line ends read as \n), what reference() returns, and REFERENCE_MS. A change to the
// work changes every budget: measure REFERENCE_MS on the Studio (the diagnostic below, in main's check) and
// change all three together, in one reviewed PR.
const PINNED = { sha256: '69e7eb7cb4dec1159c102de8787c32b3978a5d669960ca9916a2f970bd3e059f', result: 319643, REFERENCE_MS: 9 };

test('REFERENCE, what it returns and its time on the Studio change only together', () => {
  const bytes = fs.readFileSync(new URL('./lib/cpu-reference.mjs', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  assert.deepEqual({ sha256, result: reference(), REFERENCE_MS }, PINNED);
});

// The code under test, a slice of it: markdown in, blocks validated, markdown out.
const MARKDOWN = Array.from({ length: 400 }, (_, i) =>
  i % 4 === 0 ? `## Part ${i}\n` : i % 4 === 1 ? `- item ${i} with *some* [link](/p/${i}) and \`code ${i}\`\n- second ${i}\n` : `Line ${i} by the **quay**, _mark_ and a [link](https://example.com/${i}) & <b>tag</b>.\n`,
).join('\n');
function code() {
  const blocks = fromMarkdown(MARKDOWN);
  assert.equal(validate(blocks).ok, true);
  return toMarkdown(blocks).length;
}

// How many REFERENCE runs CODE costs, measured on the Studio (CODE_IN_REFERENCES), and how far another machine's
// count may stray from it. The JSON round trip REFERENCE replaced strayed 1.6 times between the Studio and ubuntu.
const CODE_IN_REFERENCES = 4.2;
const STRAY = 1.35;
const ROUNDS = 9;

test('the code under test costs the same number of REFERENCE runs on this machine as on the Studio', (t) => {
  code();
  reference();
  // Taken in turns, so both see the same load; each the median of its rounds.
  const codeMs = [];
  const referenceRuns = [];
  for (let i = 0; i < ROUNDS; i++) {
    codeMs.push(threadMicros(code) / 1000);
    referenceRuns.push(threadMicros(reference) / 1000);
  }
  const median = (list) => list.sort((a, b) => a - b)[ROUNDS >> 1];
  const ratio = median(codeMs) / median(referenceRuns);
  const now = referenceMs();
  t.diagnostic(`reference work: ${now.toFixed(1)} ms of CPU (Studio ${REFERENCE_MS} ms; slowdown ${Math.min(MAX_SLOWDOWN, Math.max(1, now / REFERENCE_MS)).toFixed(2)}x); code ${median(codeMs).toFixed(1)} ms = ${ratio.toFixed(2)} references (Studio ${CODE_IN_REFERENCES})`);
  assert.ok(ratio > CODE_IN_REFERENCES / STRAY && ratio < CODE_IN_REFERENCES * STRAY, `the code costs ${ratio.toFixed(2)} REFERENCE runs here and ${CODE_IN_REFERENCES} on the Studio: REFERENCE no longer measures this machine the way it measures the Studio (scripts/lib/cpu-reference.mjs)`);
});
