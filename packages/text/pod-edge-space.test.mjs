// SPDX-License-Identifier: Apache-2.0
// toPod: a space at the edge of a link's or a code's words is written beside it, so a, a link to " b "
// and c reads back as a b c, not abc. fromPod reads each back with the space kept.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromPod } from './pod-import.js';
import { toPod } from './writers/pod.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => ({ type: 'link', attrs: { href } });
const body = (doc) => toPod(doc).replace(/^=pod\n\n(?:=encoding UTF-8\n\n)?/, '').replace(/\n\n=cut\n$/, '');
const text = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : text(n.children ?? []))).join('');
const words = (pod) => text(fromPod(pod).doc.blocks.at(-1).content);

test('a space at the edge of a link goes beside it, and reads back', () => {
  const doc = [p(t('a'), t(' b ', [link('https://x.io/')]), t('c'))];
  assert.equal(body(doc), 'a L<b|https://x.io/> c');
  assert.equal(words(toPod(doc)), 'a b c');
  // One edge only, a link holding marks, a link to a section, and a refused address.
  assert.equal(body([p(t('a'), t(' b', [link('https://x.io/')]), t('c'))]), 'a L<b|https://x.io/>c');
  assert.equal(body([p(t('a'), t('b ', [link('https://x.io/'), 'bold']), t('c'))]), 'aB<L<b|https://x.io/>> c');
  assert.equal(body([{ type: 'heading', level: 1, content: [t('Setup')] }, p(t('see'), t(' it ', [link('#setup')]), t('now'))]).split('\n\n')[1], 'see L<it|/"Setup"> now');
  assert.equal(body([p(t('a'), t(' b ', [link('javascript:alert(1)')]), t('c'))]), 'a b c');
  // Words all spaces with a refused or missing address still part the words around them.
  assert.equal(body([p(t('a'), t('   ', [link('#missing')]), t('c'))]), 'a c');
  assert.equal(words(toPod([p(t('a'), t('   ', [link('#missing')]), t('c'))])), 'a c');
  assert.equal(body([p(t('a'), t(' ', [link('javascript:alert(1)')]), t('c'))]), 'a c');
  assert.equal(body([p(t('a'), t('', [link('#missing')]), t('c'))]), 'ac');
  assert.equal(body([p(t('a'), t('   ', ['code']), t('c'))]), 'a c');
  // A link node, as an importer writes one, keeps its edges too.
  assert.equal(body([p(t('a'), { type: 'link', href: 'https://x.io/', children: [t(' b ')] }, t('c'))]), 'a L<b|https://x.io/> c');
});

test('a space at the edge of inline code goes beside it, and reads back', () => {
  const doc = [p(t('a'), t(' b ', ['code']), t('c'))];
  assert.equal(body(doc), 'a C<b> c');
  assert.equal(words(toPod(doc)), 'a b c');
  assert.equal(body([p(t('x'), t(' a->b', ['code']), t('y'))]), 'x C<< a->b >>y');
  assert.equal(body([p(t('see'), t(' lib/Pack.pm ', ['code']), t('now'))]), 'see F<lib/Pack.pm> now');
  assert.equal(body([p(t('a'), { type: 'code', value: ' b ' }, t('c'))]), 'a C<b> c');
});

test('codes and links with no edge space, emoji, and plain text are written as before', () => {
  assert.equal(body([p(t('a'), t('b', ['code']), t('c'), t('d', [link('https://x.io/')]), t('e'))]), 'aC<b>cL<d|https://x.io/>e');
  assert.equal(body([p(t('😀'), t(' 😀 ', [link('https://x.io/')]), t('😀'))]), '😀 L<😀|https://x.io/> 😀');
  assert.equal(body([p(t('a b'))]), 'a b');
  // A paragraph opening or ending on such a link opens and ends on it: no line opens with a space.
  assert.equal(body([p(t(' b ', [link('https://x.io/')]))]), 'L<b|https://x.io/>');
});

test('many links and codes with edge spaces are written in linear time', () => {
  const content = [];
  for (let i = 0; i < 20_000; i++) content.push(t(' b ', [link('https://x.io/')]), t(' c ', ['code']));
  const out = underBudget(500, () => toPod([p(...content)]));
  assert.equal(out.split('L<b|https://x.io/>').length, 20_001);
  assert.equal(out.split('C<c>').length, 20_001);
});
