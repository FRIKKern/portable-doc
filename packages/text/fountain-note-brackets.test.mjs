// SPDX-License-Identifier: Apache-2.0
// Brackets that would open or close a [[note]]: toFountain writes a zero-width space between each pair,
// and fromFountain takes that one space out again, so [[ ]] in a doc's words read back as written, a
// run of three or more brackets holds no [[ to read as a note, and a doc's own zero-width space stays.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toFountain } from './writers/fountain.js';
import { fromFountain } from './fountain-import.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const words = (blocks) => blocks.map((b) => (b.content ?? []).map(function plain(n) { return n.type === 'text' ? n.value : (n.children ?? []).map(plain).join(''); }).join(''));
const back = (doc) => fromFountain(toFountain(doc));

test('[[ and ]] in a paragraph and a heading read back as written, with no zero-width space', () => {
  const doc = [p(t('a [[b]] c')), { type: 'heading', level: 1, content: [t('Act [[one]]')] }, p(t('[[')), p(t(']]'))];
  const { doc: read, notices } = back(doc);
  assert.deepEqual(words(read.blocks), ['a [[b]] c', 'Act [[one]]', '[[', ']]']);
  assert.deepEqual(notices, []);
});

test('a run of three or more brackets holds no [[ for a note, so no words are dropped', () => {
  for (const v of ['a [[[b]]] c', 'x [[[[y]]]] z', 'k [[[', ']]]] m']) {
    const out = toFountain([p(t(v))]);
    assert.ok(!/\[\[|\]\]/.test(out), `${JSON.stringify(out)} holds no bare [[ or ]]`);
    const { doc, notices } = fromFountain(out);
    assert.deepEqual(words(doc.blocks), [v]);
    assert.deepEqual(notices, []);
  }
});

test('a doc\'s own zero-width spaces between brackets stay, one for one', () => {
  for (const v of ['q [​[ r', 's ]​​] u', '[​[​[', 'a​b [​] c']) {
    assert.deepEqual(words(back([p(t(v))]).doc.blocks), [v]);
  }
});

test('marked brackets read back marked', () => {
  const { doc } = back([p(t('a '), t('[[b]]', ['strong']), t(' c'))]);
  assert.deepEqual(doc.blocks[0].content, [t('a '), { type: 'strong', children: [t('[[b]]')] }, t(' c')]);
});

test('a note written by hand is still a note, and a long run of brackets and zero-width spaces reads in linear time', () => {
  const { doc, notices } = fromFountain('Get in. [[Too blunt?]]\n');
  assert.deepEqual(words(doc.blocks), ['Get in.']);
  assert.deepEqual(notices.map((n) => n.code), ['fountain_notes_dropped']);
  const many = `${'[​'.repeat(50_000)}${'​'.repeat(100_000)}${']'.repeat(50_000)} x`;
  const out = underBudget(500, () => toFountain([p(t(many))]));
  const read = underBudget(500, () => fromFountain(out));
  assert.deepEqual(words(read.doc.blocks), [many]);
});
