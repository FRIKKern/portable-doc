// The playground's Outline marks a section far longer than its siblings: past three times the
// median of the other sections of its level under the same parent, and past 300 words. Its counts
// are stats --sections' counts, a loaded config's sectionWords marks it as check's budget does,
// and an edit to the doc gives new counts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { run } from '../packages/cli/commands/stats.js';
import { outlineSizes } from './playground/outline-sizes.js';
import { budgetOf, readSettings } from './playground/settings.js';

const para = (text) => ({ type: 'paragraph', text });
const heading = (text, level = 2) => ({ type: 'heading', level, text });
const words = (n) => para(Array.from({ length: n }, (_, i) => `word${i}`).join(' '));
// A section of `n` words, its one-word heading counted.
const section = (title, n, level = 2) => [heading(title, level), words(n - 1)];

// Four sibling sections of 200, 250, 180 and 2,000 words.
const FOUR = { blocks: [...section('Tides', 200), ...section('Boats', 250), ...section('Moorings', 180), ...section('Charts', 2000)] };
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

test('four siblings of 200, 250, 180 and 2,000 words: the counts and minutes are stats --sections ones, and only the last is outsized', async () => {
  const sizes = outlineSizes(FOUR, null);
  assert.deepEqual(PATHS.map((p) => sizes.rows.get(p).words), [200, 250, 180, 2000]);
  const cli = await cliOf(FOUR);
  assert.deepEqual(cli.sections.map((s) => s.path), PATHS);
  for (const s of cli.sections) assert.deepEqual([sizes.rows.get(s.path).words, sizes.rows.get(s.path).minutes], [s.words, s.minutes], s.heading);
  assert.deepEqual(PATHS.slice(0, 3).map((p) => sizes.rows.get(p).outsized), [null, null, null]);
  const last = sizes.rows.get('/blocks/6');
  assert.deepEqual(last.outsized, { times: 10, median: 200, siblings: 3 });
  assert.match(last.title, /; 10 times the median of its 3 siblings \(200 words\)$/);
  // No budget: the marker is not a budget state.
  assert.equal(last.state, null);
});

test('a section needs both: three times its siblings and over 300 words; only siblings of its level under one parent count', () => {
  // 280 words against siblings of 20: past three times, not past 300 words.
  const short = outlineSizes([...section('A', 20), ...section('B', 280), ...section('C', 20)], null);
  assert.equal(short.rows.get('/2').outsized, null);
  // 700 words against a median of 250: under three times.
  assert.equal(outlineSizes([...section('A', 200), ...section('B', 700), ...section('C', 300)], null).rows.get('/2').outsized, null);
  // A lone section has no siblings; an h3 is weighed against the other h3s under its own h2 only.
  assert.equal(outlineSizes(section('A', 5000), null).rows.get('/0').outsized, null);
  const nested = outlineSizes([...section('A', 10), ...section('a1', 100, 3), ...section('a2', 400, 3), ...section('B', 10), ...section('b1', 400, 3)], null);
  assert.deepEqual(nested.rows.get('/4').outsized, { times: 4, median: 100, siblings: 1 });
  assert.match(nested.rows.get('/4').title, /4 times the median of its 1 sibling \(100 words\)$/);
  assert.equal(nested.rows.get('/8').outsized, null);
  // Siblings of no words: no ratio, still marked.
  const empty = outlineSizes([heading(''), heading(''), ...section('C', 400)], null);
  assert.deepEqual(empty.rows.get('/2').outsized, { times: null, median: 0, siblings: 2 });
  assert.match(empty.rows.get('/2').title, /far longer than the median of its 2 siblings \(0 words\)$/);
});

test('a loaded config with sectionWords 1000 marks the long section over, the one check budget flags', () => {
  const read = readSettings('{ "budget": { "sectionWords": 1000 } }');
  assert.ok(read.config, read.error);
  const sizes = outlineSizes(FOUR, read.config);
  assert.deepEqual(PATHS.map((p) => sizes.rows.get(p).state), [null, null, null, 'over']);
  assert.match(sizes.rows.get('/blocks/6').title, /^2000 words, 200% of sectionWords \(1000\), over; 10 times/);
  const flagged = budgetOf(FOUR, read.config);
  assert.equal(flagged.length, 1);
  assert.equal(flagged[0].path, '/blocks/6');
});

test('editing a section gives new counts, and the doc is never changed', () => {
  const before = structuredClone(FOUR);
  const sizes = outlineSizes(FOUR, null);
  assert.deepEqual(FOUR, before);
  const edited = structuredClone(FOUR);
  edited.blocks[7] = words(149);
  const after = outlineSizes(edited, null);
  assert.equal(after.rows.get('/blocks/6').words, 150);
  assert.equal(after.rows.get('/blocks/6').outsized, null);
  assert.equal(after.doc.words, sizes.doc.words - 1850);
});
