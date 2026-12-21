// SPDX-License-Identifier: Apache-2.0
// toTextile: a mark open again inside itself (an italic in an italic, a bold in a bold) is written once,
// so it reads back as the mark and its words, not as words with a stray [_ and ]_ in them. Synthetic docs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toPlainText, toTextile } from './index.js';
import { fromTextile } from './textile-import.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const strong = (...children) => ({ type: 'strong', children });
const em = (...children) => ({ type: 'em', children });
const doc = (...content) => ({ type: 'doc', blocks: [{ type: 'paragraph', content }] });
const back = (d) => fromTextile(toTextile(d)).doc.blocks[0].content;

test('an italic in an italic and a bold in a bold are written once and read back as the mark alone', () => {
  assert.equal(toTextile(doc(em(em(t('a')), t('b')))), '_ab_\n');
  assert.deepEqual(back(doc(em(em(t('a')), t('b')))), [em(t('ab'))]);
  assert.deepEqual(back(doc(em(t('a'), em(t('b'))))), [em(t('ab'))]);
  assert.deepEqual(back(doc(strong(strong(t('a'))))), [strong(t('a'))]);
  assert.deepEqual(back(doc(t('x '), strong(t('a '), strong(t('b')), t(' c')), t(' y'))), [t('x '), strong(t('a b c')), t(' y')]);
});

test('a text mark inside the same mark, or one listed twice, is written once', () => {
  assert.deepEqual(back(doc(strong(t('a ', ['strong']), t('b')))), [strong(t('a b'))]);
  assert.deepEqual(back(doc(t('a', ['em', 'em']))), [em(t('a'))]);
  assert.deepEqual(back(doc({ type: 'strike', children: [{ type: 'strike', children: [t('gone')] }] })), [{ type: 'strikethrough', children: [t('gone')] }]);
});

test('other marks inside a mark still nest, and words beside an emoji or a link stay whole', () => {
  assert.deepEqual(back(doc(strong(t('a '), em(t('b')), t(' c')))), [strong(t('a '), em(t('b')), t(' c'))]);
  assert.deepEqual(back(doc(strong(em(strong(t('a')))))), [strong(em(t('a')))]);
  const linked = doc(em(t('see 😀 '), em({ type: 'link', href: 'https://example.com/a', children: [t('the site')] })));
  assert.deepEqual(back(linked), [em(t('see 😀 '), { type: 'link', href: 'https://example.com/a', children: [t('the site')] })]);
  assert.equal(toPlainText(fromTextile(toTextile(linked)).doc).trim(), toPlainText(linked).trim());
});

test('a long run of marks nested in themselves is written and read in linear time', () => {
  let deep = t('core');
  for (let i = 0; i < 40; i++) deep = i % 2 ? strong(deep, t(' x')) : em(deep, t(' y'));
  const wide = doc(...Array.from({ length: 20_000 }, (_, i) => em(t(`w${i} `), em(t('i')), t(' '))));
  const out = underBudget(400, () => toTextile(wide));
  assert.ok(!out.includes('[_'));
  const read = underBudget(400, () => fromTextile(out));
  assert.equal(read.doc.blocks[0].content.filter((n) => n.type === 'em').length, 20_000);
  assert.ok(!toTextile(doc(deep)).includes('[*['));
});
