// SPDX-License-Identifier: Apache-2.0
// toWikitext: a space at the edge of a link's words is written beside the link, so a, a link to " b "
// and c reads back as a b c, not abc. [url words] and [[Page|words]] read back with their words
// trimmed, so a space written inside the brackets was lost and the words around the link ran together.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { inlineText } from './inline.js';
import { fromWikitext } from './wikitext-import.js';
import { toWikitext } from './wikitext.js';

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href, ...children) => ({ type: 'link', href, children });
const write = (...content) => toWikitext([p(...content)]);
const back = (...content) => fromWikitext(write(...content)).doc.blocks[0].content;

test('a space at the edge of an address link is written outside the brackets', () => {
  assert.equal(write(t('a'), link('https://x.y/z', t(' b ')), t('c')), 'a [https://x.y/z b] c\n');
  assert.deepEqual(back(t('a'), link('https://x.y/z', t(' b ')), t('c')), [t('a '), link('https://x.y/z', t('b')), t(' c')]);
  assert.deepEqual(back(t('a'), link('https://x.y/z', t(' b')), t('c')), [t('a '), link('https://x.y/z', t('b')), t('c')]);
  assert.deepEqual(back(t('a'), link('https://x.y/z', t('b ')), t('c')), [t('a'), link('https://x.y/z', t('b')), t(' c')]);
});

test('a link mark on text with edge spaces keeps the spaces too', () => {
  const mark = { type: 'link', attrs: { href: 'https://x.y/z' } };
  assert.equal(inlineText(back(t('a'), { type: 'text', value: ' b ', marks: [mark] }, t('c'))), 'a b c');
});

test('a page or anchor link keeps the spaces beside it', () => {
  assert.equal(write(t('a'), link('#sec', t(' b ')), t('c')), 'a [[#sec|b]] c\n');
  assert.equal(write(t('a'), link('./other.json', t(' b ')), t('c')), 'a [[other|b]] c\n');
  assert.equal(inlineText(back(t('a'), link('#sec', t(' b ')), t('c'))), 'a b c');
});

test('a link without edge spaces is written as before', () => {
  assert.equal(write(t('a '), link('https://x.y/z', t('b')), t(' c')), 'a [https://x.y/z b] c\n');
  assert.equal(write(link('https://x.y/z', t('b', 'strong'))), "[https://x.y/z '''b''']\n");
});

test('long runs of spaces inside and around link words are written in linear time', () => {
  const n = 100_000;
  const inner = `x${' '.repeat(n)}y`;
  const out = underBudget(1000, () => write(t('a'), link('https://x.y/z', t(inner)), t('c')));
  assert.match(out, /^a\[https:\/\/x\.y\/z x +y\]c\n$/);
  underBudget(1000, () => write(t('a'), link('https://x.y/z', t(`${' '.repeat(n)}b${' '.repeat(n)}`)), t('c')));
});
