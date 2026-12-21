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
  for (const v of ['q [\u200b[ r', 's ]\u200b\u200b] u', '[\u200b[\u200b[', 'a\u200bb [\u200b] c']) {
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
  const many = `${'[\u200b'.repeat(50_000)}${'\u200b'.repeat(100_000)}${']'.repeat(50_000)} x`;
  const out = underBudget(500, () => toFountain([p(t(many))]));
  const read = underBudget(500, () => fromFountain(out));
  assert.deepEqual(words(read.doc.blocks), [many]);
});

test('brackets split across texts read back as one text would, so no [[ forms where two texts meet', () => {
  for (const parts of [['a [', '[secret]', '] b'], ['[\u200b', '['], ['x ]', '\u200b]', ']'], ['[', '\u200b', '['], ['a', '[', '[', '[', 'b']]) {
    const out = toFountain([p(...parts.map((v) => t(v)))]);
    const { doc, notices } = fromFountain(out);
    assert.deepEqual(words(doc.blocks), [parts.join('')], JSON.stringify(out));
    assert.deepEqual(notices, []);
    assert.equal(out, toFountain([p(t(parts.join('')))]), 'split texts are written as the one text');
  }
  const many = Array.from({ length: 100_000 }, (_, i) => t(i % 2 ? '\u200b' : '['));
  const out = underBudget(500, () => toFountain([p(...many)]));
  assert.deepEqual(words(underBudget(500, () => fromFountain(out)).doc.blocks), [many.map((n) => n.value).join('')]);
});

test('a note just after escaped brackets is cut whole, and the brackets before or after it stay', () => {
  for (const [src, kept] of [['[\u200b[[[note]]\n', '[['], ['[[note]]]\u200b]\n', ']]'], ['a [\u200b[[[n]]]\u200b] b\n', 'a [[]] b'], ['[[n]\u200b]]]\n', '']]) {
    const { doc, notices } = fromFountain(src);
    assert.deepEqual(words(doc.blocks), kept ? [kept] : [], JSON.stringify(src));
    assert.deepEqual(notices.map((n) => [n.code, n.count]), [['fountain_notes_dropped', 1]]);
  }
  // 50 001 [ then a note then 50 001 ], as toFountain writes a doc's words around a note: each pair escaped.
  const many = `${'[\u200b'.repeat(50_000)}[[[n]]]${'\u200b]'.repeat(50_000)}\n`;
  const { doc } = underBudget(500, () => fromFountain(many));
  assert.deepEqual(words(doc.blocks), [`${'['.repeat(50_001)}${']'.repeat(50_001)}`]);
});

test('a note whose words end in ] or ]\u200b closes at its own ]], so the words after it stay', () => {
  for (const w of ['x]\u200b', 'x]', 'x]]', 'x]\u200b\u200b']) {
    const doc = [{ type: 'callout', tone: 'tip', content: [t(w)] }, p(t('Para one')), { type: 'callout', tone: 'tip', content: [t('z')] }];
    const out = toFountain(doc);
    const { doc: read, notices } = fromFountain(out);
    assert.deepEqual(words(read.blocks), ['Para one'], JSON.stringify(out));
    assert.deepEqual(notices.map((n) => [n.code, n.count]), [['fountain_notes_dropped', 2]]);
    const alone = fromFountain(toFountain([doc[0]]));
    assert.deepEqual(words(alone.doc.blocks), []);
  }
  for (const [src, kept] of [['[[Tip: x]\u200b]]\n\nPara one\n\n[[Tip: z]]\n', ['Para one']], ['[[Tip: x]\u200b]]\n', []], ['[[note]\u200b]]\n', []], ['[[note]]]\u200b]\n', [']]']], ['[[Tip: a]\u200b]b]]\n', []]]) {
    const { doc, notices } = fromFountain(src);
    assert.deepEqual(words(doc.blocks), kept, JSON.stringify(src));
    assert.equal(notices.length, 1);
  }
  const long = `[[Tip: ${']\u200b'.repeat(50_000)}]]\n\nPara one\n`;
  assert.deepEqual(words(underBudget(500, () => fromFountain(long)).doc.blocks), ['Para one']);
  const out = underBudget(500, () => toFountain([{ type: 'callout', tone: 'tip', content: [t(`x${']\u200b'.repeat(50_000)}`)] }]));
  assert.deepEqual(words(fromFountain(out).doc.blocks), []);
});

test('a long run of zero-width spaces inside deeply nested inline nodes is read once, not once a level', () => {
  let node = t(`[${'​'.repeat(1_000_000)}`);
  for (let k = 0; k < 450; k++) node = { type: 'span', content: [node, t('​')] };
  const out = underBudget(250, () => toFountain([p(node, t('['))]));
  assert.equal(out, `[${'​'.repeat(1_000_451)}[\n`);
  assert.deepEqual(words(fromFountain(out).doc.blocks), [`[${'​'.repeat(1_000_450)}[`]);
});
