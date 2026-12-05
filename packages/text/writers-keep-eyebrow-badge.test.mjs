// SPDX-License-Identifier: Apache-2.0
// A pre-gate badge in every text writer that declares what it drops of one (keeps['eyebrow-badge'].drops
// in its writer file): its label and its tone word are written, so the tone never rides on colour alone,
// and what it drops is the badge's styling, each with why.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WRITERS, declared } from '../../scripts/lib/writers.mjs';

const badge = { type: 'pre-gate-badge', label: 'Beta', tone: 'warning', anchor: 'byline', title: 'Readers see a preview.' };
const wordsIn = (s) => new Set(s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? []);

test("each writer that declares a badge's drops writes its label, its tone word and its title", () => {
  const drops = declared('eyebrow-badge', 'drops');
  assert.deepEqual(Object.keys(drops).sort(), ['Discord messages', 'Slack messages', 'plain text', 'readable Markdown']);
  for (const [name, rows] of Object.entries(drops)) {
    // Only the badge's styling: its colour (the tone, written as a word instead) and its placement.
    assert.deepEqual(rows.map(([field]) => field), ['tone', 'anchor'], name);
    for (const [field, why] of rows) assert.ok(why.trim().split(/\s+/).length >= 3, `${name}: ${field} says why`);
    const { output } = WRITERS.find((w) => w.name === name).write([badge]);
    const words = wordsIn(output);
    for (const w of ['Beta', 'warning', 'Readers', 'preview']) assert.ok(words.has(w), `${name} writes ${w}: ${output}`);
  }
});
