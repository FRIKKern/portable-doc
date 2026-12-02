// SPDX-License-Identifier: Apache-2.0
// Seeded fuzz of the notebook import (generators and runner in packages/text/import-fuzz.mjs): random
// notebooks, valid JSON with odd cells, tags, attachments and outputs, read the ways import reads them.
// Each is refused as not a notebook, or gives a doc that validates, notices with no undefined field and
// images with names; nothing throws, falls back to one code block or hangs. FUZZ_SEED and FUZZ_COUNT
// as in packages/text/import-fuzz.test.mjs; a failure names its seed and a shrunk notebook.
import { isMainThread } from 'node:worker_threads';
import { IMPORT_FELL_BACK } from '@portable-doc/text';
import { badNotices, drive, fuzzSeeds, invalid, randomNotebook, report, serve } from '../text/import-fuzz.mjs';
import { readNotebook } from './notebook-import.js';
import { readNotebook as readInline } from './notebook-read.js';

const READS = [
  ['to stdout', (text) => readNotebook(text)],
  ['with -o and ids', (text) => readNotebook(text, { images: 'nb', ids: true })],
  ['with --all-cells', (text) => readNotebook(text, { allCells: true })],
  ['with images inline', (text) => readInline(text, { inline: 64 })],
];

function notebook(nb) {
  const text = JSON.stringify(nb);
  for (const [how, read] of READS) {
    const r = read(text);
    if (r.failure) {
      if (r.failure.kind !== 'read' || typeof r.failure.message !== 'string') return `${how}, a refusal with no read message: ${JSON.stringify(r.failure)}`;
      continue;
    }
    const problem =
      invalid({ blocks: r.doc.blocks }) ??
      badNotices(r.notices, [IMPORT_FELL_BACK]) ??
      (r.doc.title !== undefined && typeof r.doc.title !== 'string' ? `the title is not a string: ${JSON.stringify(r.doc.title)}` : null) ??
      (r.images.every((i) => typeof i?.name === 'string' && i.name !== '') ? null : 'an image has no name');
    if (problem) return `${how}, ${problem}`;
  }
  return null;
}

if (isMainThread) {
  const { default: assert } = await import('node:assert/strict');
  const { test } = await import('node:test');

  test('random notebooks import to docs that validate, with whole notices, never throwing or hanging', async () => {
    assert.deepEqual(randomNotebook(42), randomNotebook(42), 'the same seed makes the same notebook');
    const failures = await drive(new URL(import.meta.url), fuzzSeeds(), { notebook: randomNotebook });
    assert.equal(failures.length, 0, report(failures, 'packages/cli/import-fuzz.test.mjs'));
  });
} else serve({ notebook: { make: randomNotebook, check: notebook } });
