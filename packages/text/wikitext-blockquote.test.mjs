// SPDX-License-Identifier: Apache-2.0
// fromWikitext reads the <blockquote> toWikitext writes for every quote as a quote, its last
// <br />— name as its cite, not as words with the tags in them. Synthetic pages.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromWikitext, toWikitext } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const quote = (content, cite) => ({ type: 'blockquote', content, ...(cite ? { cite } : {}) });
const back = (blocks) => {
  const { doc } = fromWikitext(toWikitext({ blocks }));
  assert.ok(validate(doc).ok);
  return doc.blocks;
};

test('a quote toWikitext writes reads back as the quote, with its marks, its link and its cite', () => {
  const blocks = [
    p(t('Before.')),
    quote([t('Keep it '), { type: 'strong', children: [t('simple')] }, t(', see '), { type: 'link', href: 'https://example.com/a', children: [t('the notes')] }, t('.')], 'Ana Berg'),
    p(t('After.')),
  ];
  assert.deepEqual(back(blocks), blocks);
});

test("a quote's words and cite that wikitext would read as markup come back as written", () => {
  const blocks = [quote([t("x [y] a|b ''z'' {{t}} & <br>")], 'A [b] | c & d'), quote([t('No cite here.')]), quote([t('😀 é — not a cite')])];
  assert.deepEqual(back(blocks), blocks);
});

test('a quote with only a cite comes back with only its cite, and an empty quote writes nothing', () => {
  assert.deepEqual(back([quote([], 'Ana')]), [quote([], 'Ana')]);
  assert.deepEqual(back([quote([]), p(t('a'))]), [p(t('a'))]);
});

test('a hand-written <blockquote>: any case, attributes, lines and paragraphs inside, a close mid-line, two on one line', () => {
  const read = (s) => fromWikitext(s).doc.blocks;
  assert.deepEqual(read('<BLOCKQUOTE class="q">a<br>b</Blockquote >'), [quote([t('a b')])]);
  assert.deepEqual(read("<blockquote>\nOne '''two'''\n\nthree\n</blockquote>\nAfter"), [quote([t('One '), { type: 'strong', children: [t('two')] }, t(' three')]), p(t('After'))]);
  assert.deepEqual(read('<blockquote>a</blockquote><blockquote>b</blockquote> c'), [quote([t('a')]), quote([t('b')]), p(t('c'))]);
  assert.deepEqual(read('Words\n<blockquote>q</blockquote>'), [p(t('Words')), quote([t('q')])]);
  // A <br />— with markup after it is the quote's words, not a cite.
  assert.deepEqual(read('<blockquote>a<br />— <b>x</b></blockquote>'), [quote([t('a — '), { type: 'strong', children: [t('x')] }])]);
});

test('a <blockquote> no close follows is its words, as before', () => {
  assert.deepEqual(fromWikitext('<blockquote>no close\n\npara').doc.blocks, [p(t('<blockquote>no close')), p(t('para'))]);
  assert.deepEqual(fromWikitext('</blockquote>\n\n<blockquote>a').doc.blocks, [p(t('</blockquote>')), p(t('<blockquote>a'))]);
});

test('many quotes, and many openers no close follows, read in linear time', () => {
  const n = 40_000;
  const onOneLine = underBudget(1000, () => fromWikitext('<blockquote>a</blockquote>'.repeat(n)));
  assert.equal(onOneLine.doc.blocks.length, n);
  const unclosed = underBudget(1000, () => fromWikitext('</blockquote>\n' + '<blockquote>a\n\n'.repeat(n)));
  assert.equal(unclosed.doc.blocks.length, n + 1);
  const cites = underBudget(1000, () => fromWikitext(`<blockquote>${'a<br />— b'.repeat(n)}</blockquote>`));
  assert.equal(cites.doc.blocks.length, 1);
  assert.equal(cites.doc.blocks[0].cite, 'b');
});
