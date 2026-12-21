// SPDX-License-Identifier: Apache-2.0
// toGemtext: a code block, diff, diagram, displayed equation or code tab holding a long run of blank lines with more
// text after it is written in linear time. Its closing line ends were cut with /\n+$/, which retried at each line end
// of the run, scanned the run, met the text after it and failed: time squared in the run's length, seconds for
// 100,000 blank lines. They are cut in one walk back from the end, so the same line ends go and every other stays.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromGemtext } from './index.js';
import { toGemtext } from './gemtext.js';

const RUN = 100_000;
const inside = `a${'\n'.repeat(RUN)}b`;

test('code with a long run of blank lines inside is written in linear time and reads back whole', () => {
  const out = underBudget(100, () => toGemtext({ blocks: [{ type: 'code', lang: 'js', value: inside }] }));
  assert.equal(out, `\`\`\`js\n${inside}\n\`\`\`\n`);
  assert.deepEqual(fromGemtext(out).doc.blocks, [{ type: 'code', value: inside, lang: 'js' }]);
});

test('a diff, a diagram, a displayed equation and a code tab with the run are written in linear time too', () => {
  const blocks = [
    { type: 'diff', diff: inside },
    { type: 'diagram', source: inside },
    { type: 'equation', tex: inside, display: true },
    { type: 'code-tabs', tabs: [{ label: 'x', value: inside }] },
  ];
  for (const block of blocks) {
    const out = underBudget(100, () => toGemtext({ blocks: [block] }));
    assert.ok(out.includes(`\n${inside}\n\`\`\``), block.type);
  }
});

test('the line ends that close the code are cut as /\\n+$/ cut them, and no other character', () => {
  for (const value of ['x\n', 'x\n\n\n', 'x\r\n', 'x \n', 'x\t', 'x\n \n', '😀\n\n', 'a\n\n\nb']) {
    const out = toGemtext({ blocks: [{ type: 'code', value }] });
    assert.equal(out, `\`\`\`\n${value.replace(/\n+$/, '')}\n\`\`\`\n`, JSON.stringify(value));
  }
});

test('code of blank lines alone writes nothing; code holding ``` keeps its lines led by a space', () => {
  assert.equal(toGemtext({ blocks: [{ type: 'code', value: '\n'.repeat(RUN) }] }), '');
  assert.equal(toGemtext({ blocks: [{ type: 'code', value: 'a\n```\n\n' }] }), '```\n a\n ```\n```\n');
});

test('many code blocks, each ending in line ends, are written in linear time', () => {
  const blocks = Array.from({ length: 5_000 }, () => ({ type: 'code', value: `a${'\n'.repeat(20)}b${'\n'.repeat(20)}` }));
  const out = underBudget(200, () => toGemtext({ blocks }));
  assert.equal(out.split('```').length - 1, 10_000);
});
