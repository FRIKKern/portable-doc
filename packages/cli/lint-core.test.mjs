import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { footnoteProblems, isVague, placeOf } from './lint-core.js';

// The regular expressions isVague and placeOf used before they read their ends backward, kept to check the same
// answers on short words.
const VAGUE = new Set(['click here', 'here', 'read more', 'more', 'this link', 'link', 'her', 'les mer', 'trykk her']);
const vagueBefore = (text) => VAGUE.has(text.replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, '').replace(/\s+/g, ' ').toLowerCase());
function placeBefore(href) {
  const hash = href.indexOf('#');
  const base = hash > 0 ? href.slice(0, hash) : href;
  return base.length > 1 && base.endsWith('/') ? base.replace(/\/+$/, '') || '/' : base;
}

const EDGES = ['', ' ', '\n', '\r\n', '\r', '\t', ' ', ' ', ' ', '﻿', '.', '!', '«', '»', '—', '"', '\u{10100}', '\ud800', '\udc00', '\u{1f600}', 'x'];
const WORDS = ['here', 'Here', 'click here', 'click  here', 'read\nmore', 'les mer', 'Trykk her', 'link', 'this link', 'not here', 'her', '', 'x'];

test('isVague gives the same answer as before at every edge: white space, line ends, punctuation and surrogates', () => {
  for (const w of WORDS) {
    for (const a of EDGES) {
      for (const b of EDGES) {
        for (const text of [`${a}${w}${b}`, `${a}${a}${w}${b}${b}`, `${a}${b}${w}${a}${b}`]) assert.equal(isVague(text), vagueBefore(text), JSON.stringify(text));
      }
    }
  }
  assert.equal(isVague('  «Click here!»  '), true);
  assert.equal(isVague(' les mer… '), true);
  assert.equal(isVague('\u{10100}here\u{10100}'), true);
  assert.equal(isVague('\ud800here'), false);
  assert.equal(isVague('here\udc00'), false);
  assert.equal(isVague('the guide'), false);
  assert.equal(isVague(''), false);
  assert.equal(isVague('...'), false);
  // Words drawn from the edges and the vague words, the same seed each run.
  let seed = 7;
  const pick = (list) => list[(seed = (seed * 1103515245 + 12345) % 2147483648) % list.length];
  for (let i = 0; i < 20_000; i++) {
    const text = Array.from({ length: 1 + (i % 7) }, () => pick([...EDGES, ...WORDS])).join('');
    assert.equal(isVague(text), vagueBefore(text), JSON.stringify(text));
  }
});

test('placeOf gives the same place as before: a trailing run of / left off, a bare / and #anchor kept', () => {
  const cases = ['', '/', '//', '///', 'a', 'a/', 'a//', 'a///', '/a/', 'a/b/', 'a//b//', '#x', '#x/', '/#x', '//#x', 'a/#x', 'a//#x/', 'https://x.org/', 'https://x.org//', 'https://x.org/a//', '\n/', '/\n', ' /'];
  for (const href of cases) assert.equal(placeOf(href), placeBefore(href), JSON.stringify(href));
  assert.equal(placeOf('https://x.org/docs///#top'), 'https://x.org/docs');
  assert.equal(placeOf('///'), '/');
  assert.equal(placeOf('#top'), '#top');
  let seed = 11;
  const pick = (list) => list[(seed = (seed * 1103515245 + 12345) % 2147483648) % list.length];
  for (let i = 0; i < 20_000; i++) {
    const href = Array.from({ length: 1 + (i % 9) }, () => pick(['/', '/', '#', 'a', '.', '\n', '\ud800', ''])).join('');
    assert.equal(placeOf(href), placeBefore(href), JSON.stringify(href));
  }
});

test('link words holding a long run of punctuation or white space before more words are read in linear time', () => {
  for (const run of ['.', ' ', '\n', ' ', '\u{10100}']) {
    const text = `x${run.repeat(100_000)}x`;
    assert.equal(underBudget(250, () => isVague(text)), false, JSON.stringify(run));
  }
  assert.equal(underBudget(250, () => isVague(`here${'!'.repeat(100_000)}`)), true);
  assert.equal(underBudget(250, () => isVague(`${'('.repeat(100_000)}here${')'.repeat(100_000)}`)), true);
});

test('an address holding a long run of / before more of it is placed in linear time', () => {
  const href = `a${'/'.repeat(100_000)}b/`;
  assert.equal(underBudget(250, () => placeOf(href)), `a${'/'.repeat(100_000)}b`);
  assert.equal(underBudget(250, () => placeOf('/'.repeat(100_000))), '/');
});

const NOTE = { type: 'footnote', notes: [{ text: 'a' }] };
const PATHS = new Set(['/blocks/0', '/blocks/1']);
const EXPECTED = [
  { rule: 'footnote-unused', path: '/blocks/0', message: 'note 1 ("a") has no [1] marker in the doc; refer to it or remove it' },
  { rule: 'footnote-missing', path: '/blocks/1', message: 'the marker [2] has no note 2: the footnote block holds 1 note; write the note or remove the marker' },
];
const deep = (depth, node) => {
  for (let i = 0; i < depth; i++) node = { a: node };
  return node;
};

test('many markers in one deep text node are placed in their block in linear time', () => {
  const blocks = [NOTE, { type: 'paragraph', x: deep(300, { type: 'text', value: '[2] '.repeat(50_000) }) }];
  assert.deepEqual(underBudget(250, () => footnoteProblems(blocks, PATHS)), EXPECTED);
});

test('many text nodes under one deep spine are placed in their block in linear time', () => {
  const leaves = Array.from({ length: 20_000 }, () => ({ type: 'text', value: '[2]' }));
  const blocks = [NOTE, { type: 'paragraph', x: deep(300, { b: leaves }) }];
  assert.deepEqual(underBudget(250, () => footnoteProblems(blocks, PATHS)), EXPECTED);
});

test('a marker is placed in the longest block path it starts with, and one outside every path keeps its own', () => {
  const blocks = [NOTE, { type: 'paragraph', x: deep(3, { type: 'text', value: '[2] [3]' }) }, { type: 'paragraph', y: [{ type: 'text', value: '[2]' }] }];
  assert.deepEqual(footnoteProblems(blocks, new Set(['/blocks/0', '/blocks/1', '/blocks/1/x/a'])), [
    EXPECTED[0],
    { rule: 'footnote-missing', path: '/blocks/1/x/a', message: 'the marker [2] has no note 2: the footnote block holds 1 note; write the note or remove the marker' },
    { rule: 'footnote-missing', path: '/blocks/1/x/a', message: 'the marker [3] has no note 3: the footnote block holds 1 note; write the note or remove the marker' },
    { rule: 'footnote-missing', path: '', message: 'the marker [2] has no note 2: the footnote block holds 1 note; write the note or remove the marker' },
  ]);
});
