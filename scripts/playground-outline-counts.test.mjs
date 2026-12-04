// The playground's Outline counts: each section's words and minutes match stats --sections, a
// section over 300 words and more than three times its siblings' median is marked outsized with the
// ratio in its line, and a loaded portable-doc.json's sectionWords marks it over as check does.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { run } from '../packages/cli/commands/stats.js';
import { outlineSizes } from './playground/outline-sizes.js';
import { budgetOf, readSettings } from './playground/settings.js';

const heading = (text, level = 2) => ({ type: 'heading', level, text });
const words = (n) => ({ type: 'paragraph', text: Array.from({ length: n }, (_, i) => `word${i}`).join(' ') });
// A section of `n` words, its one-word heading counted.
const section = (name, n, level = 2) => [heading(name, level), words(n - 1)];

// Four siblings of 200, 250, 180 and 2,000 words.
const FOUR = { blocks: [...section('Tides', 200), ...section('Boats', 250), ...section('Nets', 180), ...section('Charts', 2000)] };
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

test('four siblings show their counts and minutes as stats --sections does, and only the 2,000-word one is outsized', async () => {
  const sizes = outlineSizes(FOUR, null);
  assert.deepEqual(PATHS.map((p) => sizes.rows.get(p).words), [200, 250, 180, 2000]);
  const cli = await cliOf(FOUR);
  assert.deepEqual(cli.sections.map((s) => [s.path, s.words, s.minutes]), PATHS.map((p) => [p, sizes.rows.get(p).words, sizes.rows.get(p).minutes]));
  assert.deepEqual(PATHS.map((p) => sizes.rows.get(p).outsized), [null, null, null, { times: 10, line: '10x the median of its 3 sibling sections (200 words)' }]);
});

test('a loaded portable-doc.json with sectionWords 1000 marks the long section over, as check does', () => {
  const { config } = readSettings('{ "budget": { "sectionWords": 1000 } }');
  const sizes = outlineSizes(FOUR, config);
  assert.deepEqual(PATHS.map((p) => sizes.rows.get(p).state), [null, null, null, 'over']);
  assert.deepEqual([...new Set(budgetOf(FOUR, config).map((p) => p.path))], ['/blocks/6']);
});

test('editing a section updates its count and its marker', () => {
  const edited = { blocks: [...FOUR.blocks.slice(0, 6), ...section('Charts', 500)] };
  const sizes = outlineSizes(edited, null);
  assert.equal(sizes.rows.get('/blocks/6').words, 500);
  assert.equal(sizes.rows.get('/blocks/6').outsized, null);
  assert.equal(outlineSizes(FOUR, null).rows.get('/blocks/6').words, 2000);
});

test('siblings are the headings of one level under one parent; 300 words or fewer, or a lone heading, is never marked', () => {
  // Under Tides, h3s of 20, 30 and 400 words; under Boats a lone 900-word h3.
  const nested = { blocks: [heading('Tides'), ...section('A', 20, 3), ...section('B', 30, 3), ...section('C', 400, 3), heading('Boats'), ...section('D', 900, 3)] };
  const sizes = outlineSizes(nested, null);
  assert.deepEqual(sizes.rows.get('/blocks/5').outsized, { times: 16, line: '16x the median of its 2 sibling sections (25 words)' });
  assert.equal(sizes.rows.get('/blocks/8').outsized, null);
  assert.equal(sizes.rows.get('/blocks/0').outsized, null);
  const small = outlineSizes({ blocks: [...section('A', 50), ...section('B', 50), ...section('C', 300)] }, null);
  assert.ok([...small.rows.values()].every((r) => r.outsized === null));
  assert.equal(outlineSizes({ blocks: section('Only', 5000) }, null).rows.get('/blocks/0').outsized, null);
});
