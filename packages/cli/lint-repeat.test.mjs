// SPDX-License-Identifier: Apache-2.0
// lint's repeated-word rule: the same word twice in a row, in one text leaf or across neighbouring ones, named once
// per run, and lint --fix taking the copies out with the marks of the one kept; a leaf left empty goes. A long word,
// many leaves, many pairs in one leaf and many leaves left empty are read and fixed in linear time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixRepeats, repeatProblems } from './lint-repeat.js';

const text = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content });

test('a doubled word is named once per run, and fix keeps the first copy', () => {
  const blocks = [para(text('Check the the THE tide, that that is fine')), { type: 'image', src: 'a.png', alt: 'a a chart' }];
  assert.deepEqual(repeatProblems(blocks, (s) => `<${s}>`), [
    { rule: 'repeated-word', path: '/blocks/0', message: '"<the the THE>" has the word twice in a row; remove one' },
    { rule: 'repeated-word', path: '/blocks/1', message: '"<a a>" has the word twice in a row; remove one' },
  ]);
  assert.deepEqual(fixRepeats(blocks), [
    { rule: 'repeated-word', path: '/blocks/0', message: 'the the THE -> the' },
    { rule: 'repeated-word', path: '/blocks/1', message: 'a a -> a' },
  ]);
  assert.deepEqual(blocks, [para(text('Check the tide, that that is fine')), { type: 'image', src: 'a.png', alt: 'a chart' }]);
});

test('across leaves the copy with more marks is kept, and a leaf left empty goes', () => {
  const blocks = [para(text('Read '), text('the'), text(' '), text('the', ['strong']), text(' notes and and '), text('and', ['em']), text(' more'))];
  assert.deepEqual(fixRepeats(blocks), [
    { rule: 'repeated-word', path: '/blocks/0', message: 'the the -> the' },
    { rule: 'repeated-word', path: '/blocks/0', message: 'and and and -> and' },
  ]);
  assert.deepEqual(blocks, [para(text('Read '), text('the', ['strong']), text(' notes '), text('and', ['em']), text(' more'))]);
});

test('white space of every kind, astral words and lone surrogates are cut by code unit as read', () => {
  const blocks = [para(text('𐐀 𐐨\r\nok ok\rx \ud800 \ud800 é é'))];
  assert.deepEqual(repeatProblems(blocks), [
    { rule: 'repeated-word', path: '/blocks/0', message: '"𐐀 𐐨" has the word twice in a row; remove one' },
    { rule: 'repeated-word', path: '/blocks/0', message: '"ok ok" has the word twice in a row; remove one' },
    { rule: 'repeated-word', path: '/blocks/0', message: '"é é" has the word twice in a row; remove one' },
  ]);
  fixRepeats(blocks);
  assert.deepEqual(blocks, [para(text('𐐀\r\nok\rx \ud800 \ud800 é'))]);
});

test('__proto__ and constructor are words like any other', () => {
  const blocks = JSON.parse('[{"type":"paragraph","content":[{"type":"text","value":"constructor constructor __proto__"}],"__proto__":{"text":"x"}}]');
  assert.deepEqual(fixRepeats(blocks), [{ rule: 'repeated-word', path: '/blocks/0', message: 'constructor constructor -> constructor' }]);
  assert.equal(blocks[0].content[0].value, 'constructor __proto__');
  assert.deepEqual(fixRepeats([para(text(''), text('\r'))]), []);
});

// Each was squared before: the last copy found by /\S+$/ from every character of the match, each match's leaf by
// a scan of every leaf, each cut by a walk of every leaf and a copy of the whole leaf, and each empty leaf by an
// indexOf and a splice of the whole list.
/** What fixRepeats, inside its budget, gives on `build()`'s blocks, and those blocks: it edits them, so each run gets new ones. */
function fixedInTime(build) {
  let blocks;
  const before = () => {
    blocks = build();
  };
  const fixes = underBudget(250, () => fixRepeats(blocks), 'fixRepeats', { before });
  return { fixes, blocks };
}

test('a long doubled word is read and fixed in linear time', () => {
  const word = 'a'.repeat(80000);
  assert.equal(underBudget(250, () => repeatProblems([para(text(`${word} ${word}`))])).length, 1);
  const { fixes, blocks } = fixedInTime(() => [para(text(`${word} ${word}`))]);
  assert.equal(fixes.length, 1);
  assert.equal(blocks[0].content[0].value, word);
});

test('many leaves with a pair each are read and fixed in linear time', () => {
  const many = () => [para(...Array.from({ length: 80000 }, () => text('the the x ')))];
  assert.equal(underBudget(250, () => repeatProblems(many())).length, 80000);
  const { fixes, blocks } = fixedInTime(many);
  assert.equal(fixes.length, 80000);
  assert.deepEqual(new Set(blocks[0].content.map((n) => n.value)), new Set(['the x ']));
});

test('many pairs in one leaf are fixed in linear time', () => {
  const { fixes, blocks } = fixedInTime(() => [para(text('the the x '.repeat(80000)))]);
  assert.equal(fixes.length, 80000);
  assert.equal(blocks[0].content[0].value, 'the x '.repeat(80000));
});

test('many leaves left empty are taken out in linear time', () => {
  const { fixes, blocks } = fixedInTime(() => [para(...Array.from({ length: 40000 }, (_, i) => (i % 2 ? text(' the x ', ['strong']) : text('the'))))]);
  assert.equal(fixes.length, 20000);
  assert.equal(blocks[0].content.length, 20000);
  assert.deepEqual(blocks[0].content[0], text('the x ', ['strong']));
});
