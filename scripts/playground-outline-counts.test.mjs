// The playground's Outline counts: each section's words and minutes match `portable-doc stats
// --sections --json`, a section past three times its siblings' median (and over 300 words) is marked
// outsized with the ratio in its title, a loaded config's sectionWords marks it over, and an edit
// to a section changes its count.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { run } from '../packages/cli/commands/stats.js';
import { outlineSizes } from './playground/outline-sizes.js';

const heading = (text, level = 2) => ({ type: 'heading', level, text });
const words = (n) => ({ type: 'paragraph', text: Array.from({ length: n }, (_, i) => `word${i}`).join(' ') });

// Four sibling sections of 200, 250, 180 and 2,000 words, each heading one of them.
const FOUR = { blocks: [heading('Tides'), words(199), heading('Boats'), words(249), heading('Nets'), words(179), heading('Code'), words(1999)] };
const PATHS = ['/blocks/0', '/blocks/2', '/blocks/4', '/blocks/6'];

/** `stats --sections --json` of `doc`, written to a file as the CLI reads one. */
async function cliOf(doc) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playground-outline-counts-'));
  try {
    const file = path.join(dir, 'doc.json');
    fs.writeFileSync(file, JSON.stringify(doc));
    let out = '';
    let err = '';
    const io = { stdout: (t) => void (out += t), stderr: (t) => void (err += t), readStdin: async () => '', stdinIsTTY: false };
    assert.equal(await run(['--sections', '--json', '--no-config', file], io), 0, err);
    return JSON.parse(out);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('four sibling sections show the counts and reading times stats --sections gives, and the long one is marked', async () => {
  const sizes = outlineSizes(FOUR, null);
  const cli = await cliOf(FOUR);
  assert.deepEqual(PATHS.map((p) => sizes.rows.get(p).words), [200, 250, 180, 2000]);
  assert.deepEqual(cli.sections.map((s) => [s.path, s.words, s.minutes]), PATHS.map((p) => [p, sizes.rows.get(p).words, sizes.rows.get(p).minutes]));
  assert.deepEqual(PATHS.map((p) => Boolean(sizes.rows.get(p).outsized)), [false, false, false, true]);
  assert.deepEqual(sizes.rows.get('/blocks/6').outsized, { ratio: 10, median: 200, title: '2000 words, 10× the median of its 3 siblings (200 words)' });
  // Counts are read-only: the doc is unchanged.
  assert.deepEqual(FOUR.blocks.map((b) => b.text.split(' ').length), [1, 199, 1, 249, 1, 179, 1, 1999]);
});

test("a loaded config's sectionWords of 1,000 marks the long section over, as check's budget does", () => {
  const sizes = outlineSizes(FOUR, { budget: { sectionWords: 1000 } });
  assert.deepEqual(PATHS.map((p) => sizes.rows.get(p).state), [null, null, null, 'over']);
  assert.equal(sizes.rows.get('/blocks/6').title, '2000 words, 200% of sectionWords (1000), over');
});

test('editing a section updates its count and its mark', () => {
  const edit = (n) => outlineSizes({ blocks: FOUR.blocks.map((b, i) => (i === 7 ? words(n - 1) : b)) }, null).rows.get('/blocks/6');
  assert.deepEqual([edit(650).words, edit(650).outsized?.ratio], [650, 3.3]);
  assert.deepEqual([edit(600).words, edit(600).outsized], [600, undefined], 'three times the median is not past it');
  // Past three times its siblings but not over 300 words: no mark.
  const small = (n) => outlineSizes([heading('A'), words(49), heading('B'), words(59), heading('C'), words(39), heading('D'), words(n - 1)], null).rows.get('/6');
  assert.equal(small(300).outsized, undefined);
  assert.equal(small(301).outsized?.ratio, 6);
});

test('siblings are the headings of one level under one parent; a lone section and the intro are never marked', () => {
  // Under Code, its h3s: 20, 30 and 400 words; Code itself has no sibling.
  const doc = [words(900), heading('Code'), heading('A', 3), words(19), heading('B', 3), words(29), heading('C', 3), words(399)];
  const sizes = outlineSizes(doc, null);
  assert.equal(sizes.rows.get('/1').outsized, undefined);
  assert.deepEqual(['/2', '/4', '/6'].map((p) => sizes.rows.get(p).outsized?.ratio ?? null), [null, null, 16]);
  assert.equal(sizes.intro.outsized, undefined);
  // Siblings with no words: no ratio, a plain line instead.
  const empty = outlineSizes([heading(''), heading(''), heading('C'), words(400)], null);
  assert.deepEqual(empty.rows.get('/2').outsized, { ratio: null, median: 0, title: '401 words, its 2 siblings have a median of 0 words' });
});
