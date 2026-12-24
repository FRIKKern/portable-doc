// SPDX-License-Identifier: Apache-2.0
// A mark inside a word: toNorg joins it to the letters beside it with Neorg's link modifier : (un:*believ*:able),
// as Neorg reads no mark right after or before a letter or digit, and fromNorg leaves that : out. A : of the
// doc's words in that place is written \:, so it reads back as the words :.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromNorg } from './norg-import.js';
import { toNorg } from './writers/norg.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const node = (type, value) => (type === 'code' ? { type, value } : { type, children: [t(value)] });
const write = (...content) => toNorg({ blocks: [{ type: 'paragraph', content }] });
const read = (s) => fromNorg(s).doc.blocks[0].content;
const back = (...content) => read(write(...content));

const MARKS = [['bold', 'strong'], ['italic', 'em'], ['underline', 'underline'], ['strike', 'strikethrough'], ['code', 'code']];

test('a mark inside a word writes with : on both sides and reads back as the word with its marked part', () => {
  assert.equal(write(t('un'), t('believ', ['bold']), t('able')), 'un:*believ*:able\n');
  for (const [mark, type] of MARKS) {
    assert.deepEqual(back(t('un'), t('believ', [mark]), t('able')), [t('un'), node(type, 'believ'), t('able')], mark);
    assert.deepEqual(back(t('9'), t('b', [mark])), [t('9'), node(type, 'b')], mark);
    assert.deepEqual(back(t('b', [mark]), t('9')), [node(type, 'b'), t('9')], mark);
  }
  assert.deepEqual(back(t('x'), t('2', ['sup'])), [t('x'), t('2', ['sup'])]);
});

test('letters outside the BMP join their mark as any letter does; a symbol needs no :', () => {
  assert.deepEqual(back(t('𝐀'), t('b', ['italic']), t('𝐀')), [t('𝐀'), node('em', 'b'), t('𝐀')]);
  assert.equal(write(t('😀'), t('b', ['bold']), t('😀')), '😀*b*😀\n');
  assert.deepEqual(back(t('😀'), t('b', ['bold']), t('😀')), [t('😀'), node('strong', 'b'), t('😀')]);
});

test('a letter outside the BMP right after a closer keeps it from closing, so a : before the opener stays the words :', () => {
  for (const d of ['*', '/', '_', '-', '^', '`']) {
    assert.deepEqual(read(`a:${d}b${d}𝐀`), [t(`a:${d}b${d}𝐀`)], d);
    assert.deepEqual(read(`x ${d}b${d}𝐀`), [t(`x ${d}b${d}𝐀`)], d);
  }
  // Joined with : on both sides, it reads marked, and a mark written beside it round-trips.
  assert.deepEqual(read('a:*b*:𝐀'), [t('a'), node('strong', 'b'), t('𝐀')]);
  for (const [mark, type] of MARKS) assert.deepEqual(back(t('a'), t('b', [mark]), t('𝐀')), [t('a'), node(type, 'b'), t('𝐀')], mark);
});

test('a nested mark joins at each edge it meets a letter, and a mark beside a mark or a space gets no :', () => {
  const nested = { type: 'strong', children: [t('b'), t('c', ['italic'])] };
  assert.equal(write(t('a'), nested, t('d')), 'a:*b:/c/*:d\n');
  assert.deepEqual(back(t('a'), nested, t('d')), [t('a'), { type: 'strong', children: [t('b'), node('em', 'c')] }, t('d')]);
  assert.equal(write(t('a '), t('b', ['bold']), t(' c')), 'a *b* c\n');
  assert.equal(write(t('a', ['bold']), t('b', ['italic'])), '*a*/b/\n');
});

test('the words : beside a mark and a letter are written \\: and read back as :, a lone : leaf too', () => {
  assert.equal(write(t('a:'), t('b', ['bold']), t(':c')), 'a\\:*b*\\:c\n');
  assert.deepEqual(back(t('a:'), t('b', ['bold']), t(':c')), [t('a:'), node('strong', 'b'), t(':c')]);
  assert.deepEqual(back(t('a'), t(':'), t('b', ['italic']), t(':'), t('c')), [t('a:'), node('em', 'b'), t(':c')]);
  // A : that joins nothing stays as written: after a space or a sign, or before one.
  assert.deepEqual(read('x :*b*: y'), [t('x :'), node('strong', 'b'), t(': y')]);
  assert.deepEqual(read('?:*b*:.'), [t('?:'), node('strong', 'b'), t(':.')]);
});

test('code written as its escaped words, as a ` cannot wrap it, gets no : after its last `', () => {
  const tick = { type: 'code', value: '`' };
  assert.equal(write(t('use '), tick, t('s')), 'use \\`s\n');
  assert.deepEqual(back(t('use '), tick, t('s')), [t('use `s')]);
  assert.equal(write(t('a'), { type: 'code', value: 'x`' }, t('b')), 'ax`b\n');
  assert.deepEqual(back(t('a'), { type: 'code', value: 'x`' }, t('b')), [t('ax`b')]);
  assert.deepEqual(back(t('a'), tick, t(':b')), [t('a`:b')]);
});

test('a link, and sub, which fromNorg reads no mark for (it keeps H,2,O as its words), are written beside a letter as before', () => {
  assert.equal(write(t('a'), t('b', [{ type: 'link', attrs: { href: 'https://e.x/' } }]), t('c')), 'a{https://e.x/}[b]c\n');
  assert.equal(write(t('H'), t('2', ['sub']), t('O')), 'H,2,O\n');
});

test('a mark at the edge of a list or of a node of a type no writer knows is joined, and a : beside it kept', () => {
  const b = t('b', ['bold']);
  const strong = node('strong', 'b');
  for (const wrap of [(...c) => ({ type: 'highlight', children: c }), (...c) => c, (...c) => [{ type: 'highlight', children: [c] }]]) {
    assert.equal(write(t('a:'), wrap(b), t(':c')), 'a\\:*b*\\:c\n');
    assert.deepEqual(back(t('a:'), wrap(b), t(':c')), [t('a:'), strong, t(':c')]);
    assert.equal(write(t('un'), wrap(b), t('able')), 'un:*b*:able\n');
    assert.deepEqual(back(t('un'), wrap(b), t('able')), [t('un'), strong, t('able')]);
    // An edge is its first or last piece that writes anything.
    assert.equal(write(t('a:'), wrap(t(''), b, t('')), t(':c')), 'a\\:*b*\\:c\n');
    // Words at the edge join nothing, on the side they are.
    assert.equal(write(t('a:'), wrap(t('x '), b), t(':c')), 'a:x *b*\\:c\n');
    assert.equal(write(t('a:'), wrap(b, t(' x')), t(':c')), 'a\\:*b* x:c\n');
    assert.equal(write(t('a:'), wrap(t('x')), t(':c')), 'a:x:c\n');
    assert.equal(write(t('a:'), wrap({ type: 'code', value: 'b' }), t(':c')), 'a\\:`b`\\:c\n');
  }
});

test('many marks inside words write and read back in linear time', () => {
  const n = 20000;
  const content = [];
  for (let i = 0; i < n; i++) content.push(t('un'), t('b', [i % 2 ? 'bold' : 'italic']), t(i % 3 ? 'c' : ':'));
  const doc = { blocks: [{ type: 'paragraph', content }] };
  const norg = underBudget(1500, () => toNorg(doc));
  const read = underBudget(1500, () => fromNorg(norg)).doc.blocks[0].content;
  assert.equal(read.filter((x) => x.type === 'strong').length, n / 2);
  assert.equal(read.filter((x) => x.type === 'em').length, n / 2);
});
