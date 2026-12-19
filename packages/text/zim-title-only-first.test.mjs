// SPDX-License-Identifier: Apache-2.0
// fromZim takes a level 1 heading as the page's title only when it comes before any block. A level 1
// heading after words is a heading where it stands: toZim writes a doc's own level 1 heading after a
// paragraph as ====== words ======, and it reads back in its place, not lifted out to the title.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromZim } from './zim-import.js';
import { toZim } from './zim.js';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const HEAD = 'Content-Type: text/x-zim-wiki\nWiki-Format: zim 0.6\n\n';

test('a level 1 heading after a paragraph round-trips in its place and is no title', () => {
  const doc = { blocks: [p('Intro words.'), h(1, 'Part one'), p('Body words.')] };
  const zim = toZim(doc);
  assert.equal(zim, `${HEAD}Intro words.\n\n====== Part one ======\n\nBody words.\n`);
  const back = fromZim(zim).doc;
  assert.equal(back.title, undefined);
  assert.deepEqual(back.blocks, doc.blocks);
});

test('a titled doc keeps its title and its later level 1 headings', () => {
  const doc = { title: 'Notebook', blocks: [p('Intro.'), h(1, 'Part one'), p('One.'), h(1, 'Part two'), p('Two.')] };
  const back = fromZim(toZim(doc)).doc;
  assert.equal(back.title, 'Notebook');
  assert.deepEqual(back.blocks, doc.blocks);
});

test('a level 1 heading first on the page is still the title', () => {
  const back = fromZim(`${HEAD}====== Trip ======\n\nWords.\n\n====== Later ======\n`).doc;
  assert.equal(back.title, 'Trip');
  assert.deepEqual(back.blocks, [p('Words.'), h(1, 'Later')]);
});

test('many level 1 headings after words read in one linear pass', () => {
  const src = `${HEAD}Lead.\n\n${Array.from({ length: 4000 }, (_, i) => `====== H${i} ======\n\nw${i}\n`).join('\n')}`;
  const back = underBudget(1000, () => fromZim(src)).doc;
  assert.equal(back.title, undefined);
  assert.equal(back.blocks.filter((b) => b.type === 'heading' && b.level === 1).length, 4000);
});
