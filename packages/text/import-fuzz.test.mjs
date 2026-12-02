// SPDX-License-Identifier: Apache-2.0
// Seeded fuzz of the Markdown and HTML imports (generators and runner in import-fuzz.mjs): every result
// validates, no notice holds an undefined field, nothing throws, falls back to one code block or hangs,
// and the import stays within its work budget. 300 seeds by default; FUZZ_SEED=<n> FUZZ_COUNT=<m>
// runs others, FUZZ_COUNT=5000 a long sweep by hand. A failure names its seed and a shrunk input.
import { isMainThread } from 'node:worker_threads';
import { badNotices, drive, fuzzSeeds, invalid, randomHtml, randomMarkdown, report, serve } from './import-fuzz.mjs';
import { IMPORT_FELL_BACK, IMPORT_WORK, readHtml, readMarkdown } from './index.js';

// A budget and a line bound small enough to cut most random texts, so the cut paths run too.
const SMALL = { ...IMPORT_WORK, budget: 3000, lineBytes: 120 };

function markdown(md) {
  for (const limits of [undefined, SMALL]) {
    const r = readMarkdown(md, limits);
    const problem = invalid({ blocks: r.blocks }) ?? badNotices(r.notices, [IMPORT_FELL_BACK]);
    if (problem) return `${limits ? 'with a small budget, ' : ''}${problem}`;
    // The net is markdown-it's own count of its work: it fires only when the read did more than the budget allows.
    if (r.notices.some((n) => n.rule === 'net')) return `${limits ? 'with a small budget, ' : ''}the read passed its work budget (the net fired)`;
  }
  return null;
}

function html(text) {
  for (const options of [undefined, { wholePage: true }]) {
    const r = readHtml(text, options);
    const problem = invalid({ blocks: r.blocks }) ?? badNotices(r.notices);
    if (problem) return `${options ? 'whole page, ' : ''}${problem}`;
    if (r.title !== undefined && typeof r.title !== 'string') return `the title is not a string: ${JSON.stringify(r.title)}`;
  }
  return null;
}

const KINDS = { markdown: { make: randomMarkdown, check: markdown }, html: { make: randomHtml, check: html } };

if (isMainThread) {
  const { default: assert } = await import('node:assert/strict');
  const { test } = await import('node:test');
  const { shrink } = await import('./import-fuzz.mjs');

  test('the shrinker cuts a failing input down to what still fails, and a failure names its seed', () => {
    assert.equal(shrink('aaa <b> zzz', (s) => s.includes('<b>')), '<b>');
    assert.deepEqual(shrink({ cells: [1, { x: 'keep me' }, 3], other: 'y' }, (v) => JSON.stringify(v).includes('me')), { cells: [{ x: 'me' }] });
    assert.match(report([{ kind: 'markdown', seed: 7, problem: 'boom', input: '"x"' }], 'f.mjs'), /markdown seed 7 \(FUZZ_SEED=7 FUZZ_COUNT=1 node --test f\.mjs\): boom\n {2}shrunk input: "x"/);
    assert.equal(randomMarkdown(42), randomMarkdown(42), 'the same seed makes the same text');
    assert.equal(randomHtml(42), randomHtml(42));
  });

  test('random Markdown and HTML import to docs that validate, with whole notices, within the work budget, never throwing or hanging', async () => {
    const failures = await drive(new URL(import.meta.url), fuzzSeeds(), { markdown: randomMarkdown, html: randomHtml });
    assert.equal(failures.length, 0, report(failures, 'packages/text/import-fuzz.test.mjs'));
  });
} else serve(KINDS);
