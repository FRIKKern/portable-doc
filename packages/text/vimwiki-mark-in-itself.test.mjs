// SPDX-License-Identifier: Apache-2.0
// toVimwiki: a mark open again inside itself (an italic in an italic, a bold in a bold, a strike in a strike)
// is written once, so it reads back as the mark and its words, not as words with a stray _ * or ~~ in them.
// Synthetic docs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toPlainText } from './index.js';
import { fromVimwiki } from './vimwiki-import.js';
import { toVimwiki } from './writers/vimwiki.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const strong = (...children) => ({ type: 'strong', children });
const em = (...children) => ({ type: 'em', children });
const strike = (...children) => ({ type: 'strikethrough', children });
const sub = (...children) => ({ type: 'sub', children });
const link = (href) => ({ type: 'link', href, children: [t(href)] });
const doc = (...content) => ({ type: 'doc', blocks: [{ type: 'paragraph', content }] });
const back = (d) => fromVimwiki(toVimwiki(d)).doc.blocks[0].content;

test('an italic in an italic, a bold in a bold and a strike in a strike are written once and read back as the mark', () => {
  assert.equal(toVimwiki(doc(t('x '), em(em(t('a')), t('b')), t(' y'))), 'x _ab_ y\n');
  assert.deepEqual(back(doc(t('x '), em(em(t('a')), t('b')), t(' y'))), [t('x '), em(t('ab')), t(' y')]);
  assert.deepEqual(back(doc(t('x '), strong(t('a '), strong(t('b')), t(' c')), t(' y'))), [t('x '), strong(t('a b c')), t(' y')]);
  assert.deepEqual(back(doc(t('x '), strike(strike(t('gone'))), t(' y'))), [t('x '), strike(t('gone')), t(' y')]);
});

test('a text run marked with the mark already open round it is written once', () => {
  assert.deepEqual(back(doc(t('x '), strong(t('a ', ['strong']), t('b')), t(' y'))), [t('x '), strong(t('a b')), t(' y')]);
  assert.deepEqual(back(doc(t('x '), em(t('a', ['italic'])), t(' y'))), [t('x '), em(t('a')), t(' y')]);
});

test('other marks inside a mark still nest, and the words read back whole', () => {
  const nested = doc(t('x '), strong(t('a '), em(t('b')), t(' c')), t(' y'));
  assert.equal(toVimwiki(nested), 'x *a _b_ c* y\n');
  const deep = doc(t('x '), strong(em(strong(t('a')))), t(' y'));
  assert.equal(toVimwiki(deep), 'x *_a_* y\n');
  for (const d of [nested, deep]) assert.equal(toPlainText(fromVimwiki(toVimwiki(d)).doc).trim(), toPlainText(d).trim());
});

test('a bold heading in a list writes a bold in its words once', () => {
  const listed = { type: 'doc', blocks: [{ type: 'list', items: [{ children: [{ type: 'heading', level: 2, content: [t('a '), strong(t('b'))] }] }] }] };
  assert.equal(toVimwiki(listed), '-\n  *a b*\n');
});

test('an address in a mark dropped as already open, or before words that start with a space, stays whole', () => {
  const url = 'https://example.org/a_b';
  assert.equal(toVimwiki(doc(strong(strong(t(url)), t(' now')))), `*${url} now*\n`);
  assert.deepEqual(back(doc(strong(strong(t(url)), t(' now')))), [strong(link(url), t(' now'))]);
  assert.deepEqual(back(doc(strong(t(url, ['strong']), t(' now')))), [strong(link(url), t(' now'))]);
  assert.deepEqual(back(doc(strong(t(url), t(' now')))), [strong(link(url), t(' now'))]);
});

test('a lone , or : at the end of one run and the start of the next never join into ,, or ::', () => {
  assert.equal(toVimwiki(doc(sub(t('a,'), sub(t(',b'))))), ',,a,`,`b,,\n');
  assert.deepEqual(back(doc(sub(t('a,'), sub(t(',b'))))), [t('a,,b', ['sub'])]);
  assert.deepEqual(back(doc(sub(t('a,'), t(',b')))), [t('a,,b', ['sub'])]);
  assert.deepEqual(back(doc(t('a,'), sub(t('b')))), [t('a'), { type: 'code', value: ',' }, t('b', ['sub'])]);
  assert.equal(toVimwiki(doc(t('term:'), t(':b'))), 'term:`:`b\n');
  // A ~ is escaped on its own, so a strike's ~ and its inner strike's ~ never join into ~~.
  const struck = doc(strike(t('a~'), strike(t('~b'))));
  assert.equal(toVimwiki(struck), '~~a`~``~`b~~\n');
  assert.equal(toPlainText(fromVimwiki(toVimwiki(struck)).doc).trim(), 'a~~b');
  assert.equal(back(struck).length, 1);
});

test('a long run of marks nested in themselves is written in linear time', () => {
  let deep = t('core');
  for (let i = 0; i < 60; i++) deep = i % 2 ? strong(deep, t(' x')) : em(deep, t(' y'));
  const out = toVimwiki(doc(deep));
  assert.equal((out.match(/\*/g) ?? []).length, 2);
  assert.equal((out.match(/_/g) ?? []).length, 2);
  const wide = doc(...Array.from({ length: 4000 }, (_, i) => em(t(`w${i} `), em(t('z ')))));
  underBudget(1000, () => toVimwiki(wide));
});
