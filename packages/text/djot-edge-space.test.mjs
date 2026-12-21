// SPDX-License-Identifier: Apache-2.0
// toDjot: a space at the edge of a link's or inline code's words is written beside it, so a, a link to " b "
// and c reads back as a b c, not abc: [ b ](x) and ` b ` read back as b alone. fromDjot reads each back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDjot } from './djot-import.js';
import { toDjot } from './writers/djot.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => ({ type: 'link', attrs: { href } });
const body = (doc) => toDjot(doc).trimEnd();
const text = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : text(n.children ?? []))).join('');
const words = (djot) => text(fromDjot(djot).doc.blocks.at(-1).content);

test('a space at the edge of a link goes beside it, and reads back', () => {
  const doc = [p(t('a'), t(' b ', [link('https://x.io/')]), t('c'))];
  assert.equal(body(doc), 'a [b](https://x.io/) c');
  assert.equal(words(toDjot(doc)), 'a b c');
  // One edge only, a link under a mark, and a refused address.
  assert.equal(body([p(t('a'), t(' b', [link('https://x.io/')]), t('c'))]), 'a [b](https://x.io/)c');
  assert.equal(body([p(t('a'), t('b ', [link('https://x.io/'), 'bold']), t('c'))]), 'a*[b](https://x.io/)* c');
  assert.equal(words(toDjot([p(t('a'), t('b ', [link('https://x.io/'), 'bold']), t('c'))])), 'ab c');
  assert.equal(body([p(t('a'), t(' b ', [link('javascript:alert(1)')]), t('c'))]), 'a b c');
  // Words all spaces to a refused address still part the words around them.
  assert.equal(body([p(t('a'), t('   ', [link('javascript:alert(1)')]), t('c'))]), 'a c');
  // A link node, as an importer writes one, keeps its edges too.
  assert.equal(body([p(t('a'), { type: 'link', href: 'https://x.io/', children: [t(' b ')] }, t('c'))]), 'a [b](https://x.io/) c');
  assert.equal(words(toDjot([p(t('a'), { type: 'link', href: 'https://x.io/', children: [t(' b ')] }, t('c'))])), 'a b c');
});

test('a space at the edge of inline code goes beside it, and reads back', () => {
  const doc = [p(t('a'), t(' b ', ['code']), t('c'))];
  assert.equal(body(doc), 'a `b` c');
  assert.equal(words(toDjot(doc)), 'a b c');
  assert.equal(body([p(t('a'), { type: 'code', value: ' b ' }, t('c'))]), 'a `b` c');
  assert.equal(body([p(t('x'), t(' `y', ['code']), t('z'))]), 'x `` `y ``z');
  // Code spans side by side still go out as one span, its edge spaces beside it once.
  assert.equal(body([p(t('a'), t(' b', ['code']), t('c ', ['code']), t('d'))]), 'a `bc` d');
  assert.equal(words(toDjot([p(t('a'), t(' b', ['code']), t('c ', ['code']), t('d'))])), 'a bc d');
});

test('codes and links with no edge space are written as before', () => {
  assert.equal(body([p(t('a'), t('b', ['code']), t('c'), t('d', [link('https://x.io/')]), t('e'))]), 'a`b`c[d](https://x.io/)e');
  assert.equal(body([p(t('Wow!'), t('d', [link('https://x.io/')]))]), 'Wow\\![d](https://x.io/)');
  assert.equal(body([p(t(' b ', [link('https://x.io/')]))]), '[b](https://x.io/)');
});

test('many links and codes with edge spaces are written in linear time', () => {
  const content = [];
  for (let i = 0; i < 20_000; i++) content.push(t(' b ', [link('https://x.io/')]), t('x'), t(' c ', ['code']), t('y'));
  const out = underBudget(2000, () => toDjot([p(...content)]));
  assert.equal(out.split('[b](https://x.io/) x').length, 20_001);
  assert.equal(out.split(' `c` ').length, 20_001);
});
