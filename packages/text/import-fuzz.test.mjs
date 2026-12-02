// Seeded fuzz of the text importers: random Markdown and HTML (import-fuzz-cases.mjs) through
// readMarkdown and readHtml. Every result validates, every notice has a code and no undefined field,
// nothing throws, and each import stays in its work budget and under CPU_MS of CPU. A failure names
// its seed and the input shrunk. FUZZ_SEED=<n> FUZZ_COUNT=<n> node --test this file runs others.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fuzz, htmlOf, importProblem, markdownOf, resultProblem } from './import-fuzz-cases.mjs';
import { seeded } from './import-work-cases.mjs';
import { planText } from './import-work.js';
import { IMPORT_WORK, readHtml, readMarkdown } from './index.js';

// An import that never returns fails its test here instead of holding the run.
const HANG = { timeout: 120_000 };

const markdownProblem = (out, md) =>
  resultProblem(out) ??
  (planText(md).work > IMPORT_WORK.budget && !out.notices.some((n) => n.code === IMPORT_WORK.notice) ? 'past the work budget, with no import_work_spent notice' : undefined);
const htmlProblem = (out) => resultProblem(out) ?? (out.title !== undefined && typeof out.title !== 'string' ? `title is ${JSON.stringify(out.title)}` : undefined);

test('random Markdown: readMarkdown gives blocks that validate and whole notices, in its budget, and never throws', HANG, () => {
  fuzz('readMarkdown', markdownOf, (md) => importProblem(readMarkdown, markdownProblem, md));
});

test('random HTML: readHtml, article only and whole page, gives blocks that validate and whole notices, and never throws', HANG, () => {
  fuzz('readHtml', htmlOf, (html) => importProblem((h) => readHtml(h), htmlProblem, html) ?? importProblem((h) => readHtml(h, { wholePage: true }), htmlProblem, html));
});

test('a broken importer fails naming the seed, with the input shrunk to what breaks it', () => {
  const broken = (md) => ({ blocks: md.includes('|') ? [{ type: 'not_a_block' }] : [], notices: [] });
  assert.throws(
    () => fuzz('broken', markdownOf, (md) => importProblem(broken, resultProblem, md), { seed: 1, count: 300 }),
    (error) => {
      const m = /^broken: seed (\d+) \(FUZZ_SEED=\1 FUZZ_COUNT=1 runs it alone\): the blocks do not validate: .*\nshrunk input \(1 of (\d+) characters\): (.*)$/s.exec(error.message);
      assert.ok(m, error.message);
      assert.equal(JSON.parse(m[3]), '|');
      assert.ok(markdownOf(seeded(Number(m[1]))).includes('|'), 'the named seed makes the input that broke it');
      return true;
    },
  );
});
