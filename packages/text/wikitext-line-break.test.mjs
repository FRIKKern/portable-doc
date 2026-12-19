// SPDX-License-Identifier: Apache-2.0
// toWikitext writes a line break in words as <br />, but Wikitext import read each <br> as a space, so a then a
// break then b came back as the words a b. A <br> now reads back as the line break, in a paragraph, a heading,
// a quote, a cell, a mark, a link or inline code; the spaces on either side of it go, as MediaWiki shows them.
// A source line end inside a paragraph is still a space, and long runs of breaks or spaces read in linear time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromWikitext, toWikitext } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const read = (s) => fromWikitext(s).doc.blocks;
const back = (blocks) => read(toWikitext({ blocks }));

test('a line break toWikitext writes reads back as the break, not a space', () => {
  const doc = [p(t('first line\nsecond line\nthird'))];
  assert.equal(toWikitext({ blocks: doc }), 'first line<br />second line<br />third\n');
  assert.deepEqual(back(doc), doc);
  assert.deepEqual(back([p(t('😀\n😀\n\nz'))]), [p(t('😀\n😀\n\nz'))]);
});

test('a break in a heading, a quote, a table cell, a mark, a link or inline code reads back where it was', () => {
  const blocks = [
    { type: 'heading', level: 2, content: [t('a\nb')] },
    { type: 'blockquote', content: [t('to be\nor not')] },
    { type: 'table', head: [[t('h\ni')]], rows: [[[t('a\nb')]]] },
    p({ type: 'strong', children: [t('a\nb')] }, t('\n'), { type: 'em', children: [t('c')] }),
    p({ type: 'strikethrough', children: [t('a\nb')] }, t(' '), { type: 'underline', children: [t('c\nd')] }),
    p({ type: 'link', href: 'https://e.x/', children: [t('a\nb')] }),
    p({ type: 'code', value: 'a\nb' }),
  ];
  for (const b of blocks) assert.deepEqual(back([b]), [b], JSON.stringify(b));
});

test('the spaces round a <br> go; a source line end and words with no break are read as before', () => {
  assert.deepEqual(read('a <br> b'), [p(t('a\nb'))]);
  assert.deepEqual(read('a\t<br/>\tb'), [p(t('a\nb'))]);
  assert.deepEqual(read("'''a''' <br /> ''b''"), [p({ type: 'strong', children: [t('a')] }, t('\n'), { type: 'em', children: [t('b')] })]);
  assert.deepEqual(read("'''a <br> b'''"), [p({ type: 'strong', children: [t('a\nb')] })]);
  assert.deepEqual(read('a\nb'), [p(t('a b'))]);
  assert.deepEqual(read('a  b'), [p(t('a b'))]);
  assert.deepEqual(read('a<nowiki><br></nowiki>b'), [p(t('a<br>b'))]);
  assert.deepEqual(read(toWikitext({ blocks: [p(t('a <br> b'))] })), [p(t('a <br> b'))]);
});

test('long runs of breaks and of spaces round a break read in linear time', () => {
  const n = 100_000;
  const breaks = underBudget(1000, () => read(`${'w<br />'.repeat(n)}end`));
  assert.equal(breaks[0].content[0].value, `${'w\n'.repeat(n)}end`);
  const spaces = underBudget(1000, () => read(`'''a${' '.repeat(n)}<br>${' '.repeat(n)}b'''`));
  assert.deepEqual(spaces, [p({ type: 'strong', children: [t('a\nb')] })]);
  const marked = underBudget(1000, () => read("'''a<br>b''' ".repeat(n / 4)));
  assert.equal(marked[0].content.length, n / 2 - 1);
});

test('words and breaks with spaces round each read in linear time, the text never copied whole at each break', () => {
  const word = 'abcdefghijklmnopqrst';
  const n = 50_000;
  const blocks = underBudget(500, () => read(`${word} <br /> `.repeat(n)));
  assert.equal(blocks[0].content[0].value, `${word}\n`.repeat(n - 1) + word);
});
