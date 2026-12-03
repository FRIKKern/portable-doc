// The playground's Outline sizes: outlineSizes gives each top-level section the words and minutes
// `portable-doc stats --sections --json` gives it, and colours a section near (90 percent) or over
// the Settings' sectionWords; with no budget no colour is set.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { run } from '../packages/cli/commands/stats.js';
import { headingsOf } from './playground/outline.js';
import { outlineSizes, summaryLine } from './playground/outline-sizes.js';

const para = (text) => ({ type: 'paragraph', text });
const heading = (text, level = 2) => ({ type: 'heading', level, text });
const words = (n) => para(Array.from({ length: n }, (_, i) => `word${i}`).join(' '));

// Three sections: 95, 121 and 20 words, headings counted; the second has an h3.
const THREE = { blocks: [heading('Tides'), words(94), heading('Boats'), words(60), heading('Moorings', 3), words(59), heading('Code'), words(19)] };

/** `stats --sections --json` of `doc`, written to a file as the CLI reads one. */
async function cliOf(doc) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playground-outline-sizes-'));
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

test('each section row carries the words and minutes stats --sections --json gives it', async () => {
  const cli = await cliOf(THREE);
  const sizes = outlineSizes(THREE, null);
  assert.equal(cli.sections.length, 3);
  for (const s of cli.sections) {
    const row = sizes.rows.get(s.path);
    assert.ok(row, s.path);
    assert.deepEqual([row.words, row.minutes], [s.words, s.minutes], s.heading);
  }
  assert.deepEqual([sizes.doc.words, sizes.doc.minutes], [cli.words, cli.minutes]);
  assert.deepEqual(cli.sections.map((s) => s.words), [95, 121, 20]);
  // The h3 gets its own section's size, and every top-level heading the Outline lists has a row.
  assert.deepEqual([sizes.rows.get('/blocks/4').words, sizes.rows.get('/blocks/4').state], [60, null]);
  for (const h of headingsOf(THREE)) assert.ok(sizes.rows.has(h.path), h.path);
  assert.equal(summaryLine(sizes), '236 words, 2 min read');
});

test('with sectionWords 100 a 95-word section is near and a 121-word one over, the percent in its title', () => {
  const sizes = outlineSizes(THREE, { budget: { sectionWords: 100, docWords: 300 } });
  assert.equal(sizes.rows.get('/blocks/0').state, 'near');
  assert.equal(sizes.rows.get('/blocks/0').title, '95 words, 95% of sectionWords (100)');
  assert.equal(sizes.rows.get('/blocks/2').state, 'over');
  assert.equal(sizes.rows.get('/blocks/2').title, '121 words, 121% of sectionWords (100), over');
  assert.equal(sizes.rows.get('/blocks/6').state, null);
  assert.equal(sizes.doc.state, null);
  assert.equal(sizes.doc.title, '236 words, 78% of docWords (300)');
  // Exactly at the limit is near, not over, as check flags only what passes it.
  assert.equal(outlineSizes([heading('One'), words(99)], { budget: { sectionWords: 100 } }).rows.get('/0').state, 'near');
});

test('without a budget no colour is set; an intro and a bare array count too; a doc past the cap is not counted', () => {
  for (const config of [null, {}, { lint: {} }]) {
    const sizes = outlineSizes(THREE, config);
    assert.ok([...sizes.rows.values(), sizes.doc].every((r) => r.state === null), JSON.stringify(config));
  }
  const bare = outlineSizes([words(5), heading('A'), words(3)], { budget: { sectionWords: 5 } });
  assert.deepEqual([bare.intro.words, bare.intro.state], [5, 'near']);
  assert.deepEqual([bare.rows.get('/1').words, bare.rows.get('/1').state], [4, null]);
  assert.equal(summaryLine(bare), '9 words, 1 min read; intro 5 words');
  assert.deepEqual(outlineSizes(THREE, null, 100), { tooBig: true });
});
