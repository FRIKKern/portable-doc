// SPDX-License-Identifier: Apache-2.0
// toTextile and fromTextile: a no-break space (U+00A0, U+202F) in a heading, a list item, a table cell, an
// image's alt text or a note is a character of the words and reads back as written, as it already did in a
// paragraph, not as a plain space that lets 10 km break across a line. Line breaks, tabs and runs of
// spaces there are still one space. Synthetic docs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toTextile } from './textile.js';
import { fromTextile } from './textile-import.js';

const NBSP = '10\u00a0km';
const NARROW = '5 kg';
const t = (value) => ({ type: 'text', value });
const doc = (...blocks) => ({ type: 'doc', blocks });
const back = (d) => fromTextile(toTextile(d)).doc.blocks;
const words = (v) => JSON.stringify(v);

test('a no-break space in a heading, an item, a cell and an alt is written and read back as written', () => {
  for (const s of [NBSP, NARROW]) {
    const heading = back(doc({ type: 'heading', level: 2, content: [t(`Walk ${s}`)] }))[0];
    assert.deepEqual(heading, { type: 'heading', level: 2, content: [t(`Walk ${s}`)] });

    const item = toTextile(doc({ type: 'list', items: [{ content: [t(`walk ${s}`)] }] }));
    assert.equal(item, `* walk ${s}\n`);
    assert.ok(words(fromTextile(item).doc.blocks).includes(s));

    const cell = toTextile(doc({ type: 'table', rows: [['Leg'], [s]] }));
    assert.ok(cell.includes(`|${s}|`), cell);
    assert.ok(words(fromTextile(cell).doc.blocks).includes(s));

    const image = back(doc({ type: 'image', src: 'https://example.com/map.png', alt: `map ${s}` }));
    assert.ok(words(image).includes(`map ${s}`), words(image));
  }
});

test('a no-break space in a note reads back as written', () => {
  const read = fromTextile(`p. Walk[1]\n\nfn1. about ${NBSP}`).doc.blocks;
  assert.deepEqual(read.at(-1), { type: 'footnote', notes: [{ text: `about ${NBSP}` }] });
});

test('a no-break space at the edge of a field, or one alone, is written and read back as written', () => {
  const cases = {
    heading: (s) => [{ type: 'heading', level: 2, content: [t(s)] }],
    paragraph: (s) => [{ type: 'paragraph', content: [t(s)] }],
    item: (s) => [{ type: 'list', items: [{ content: [t(s)] }] }],
    cell: (s) => [{ type: 'table', rows: [['Leg'], [s]] }],
    alt: (s) => [{ type: 'image', src: 'https://example.com/map.png', alt: s }],
    note: (s) => [{ type: 'paragraph', content: [t('Walk[1]')] }, { type: 'footnote', notes: [{ text: s }] }],
  };
  const read = {
    heading: (b) => b[0].content,
    paragraph: (b) => b[0].content,
    item: (b) => b[0].items[0],
    cell: (b) => b[0].rows[1][0],
    alt: (b) => b[0].alt,
    note: (b) => b.at(-1).notes[0].text,
  };
  for (const s of ['\u00a0', '\u202f', '\u00a0a\u00a0', '\u202fa\u202f', 'a\u00a0']) {
    for (const [k, make] of Object.entries(cases)) {
      const out = toTextile(doc(...make(s)));
      const got = read[k](fromTextile(out).doc.blocks);
      const want = k === 'alt' || k === 'note' ? s : [t(s)];
      assert.deepEqual(got, want, `${k} ${words(s)}: ${words(out)}`);
    }
  }
});

test('line breaks, tabs and runs of spaces in a heading or a note are still one space', () => {
  assert.equal(toTextile(doc({ type: 'heading', level: 2, content: [t(' a \n\t b  c ')] })), 'h2. a b c\n');
  assert.deepEqual(fromTextile('h2. a \t b').doc.blocks[0].content, [t('a b')]);
  assert.deepEqual(fromTextile('p. x[1]\n\nfn1. a \t b').doc.blocks.at(-1).notes, [{ text: 'a b' }]);
});

test('a long heading of spaces and no-break spaces is written and read in linear time', () => {
  const long = `${'w \u00a0\t'.repeat(50_000)}end`;
  const out = underBudget(1000, () => toTextile(doc({ type: 'heading', level: 2, content: [t(long)] })));
  assert.equal(out.split('\u00a0').length - 1, 50_000);
  const read = underBudget(1000, () => fromTextile(out));
  assert.equal(words(read.doc.blocks[0]).split('\u00a0').length - 1, 50_000);
});
