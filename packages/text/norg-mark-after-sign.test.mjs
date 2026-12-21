// SPDX-License-Identifier: Apache-2.0
// fromNorg: a mark opens after punctuation or a symbol, as Neorg reads it and as toNorg writes it, so
// words ending in ?, :, —, “ or any sign but a letter, a digit or a bare / or - read back with the mark
// that follows them. A / or - that ends no mark, and a letter (in or outside the BMP), still keep an
// opener after them as text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromNorg } from './norg-import.js';
import { toNorg } from './writers/norg.js';

const t = (value) => ({ type: 'text', value });
const mark = (type, value) => (type === 'code' ? { type, value } : { type, children: [t(value)] });
const read = (s) => fromNorg(s).doc.blocks[0].content;
const TYPES = ['strong', 'em', 'underline', 'strikethrough', 'code'];
// Signs a doc's words may end in right before a mark. Each is neither a letter nor a digit.
const SIGNS = ['?', ':', '.', ',', ';', '!', '=', '@', '#', '%', '&', '+', '~', '|', '<', '>', '—', '–', '…', '“', '«', '¿', '§', '€', '😀'];

test('words ending in a sign, then any mark, write and read back as the same two pieces', () => {
  for (const sign of SIGNS) {
    for (const type of TYPES) {
      const content = [t(`x ${sign}`), mark(type, 'b'), t(' y')];
      const norg = toNorg({ blocks: [{ type: 'paragraph', content }] }, { body: true });
      assert.deepEqual(read(norg), content, `${sign} then ${type}: ${norg}`);
    }
  }
});

test('a sign right before an opener leads it, so ?*b*, a\\:/b/ and “*x*” read marked', () => {
  assert.deepEqual(read('?*@*'), [t('?'), mark('strong', '@')]);
  // After a letter, : is Neorg's link modifier, which joins the mark to the word; \: is the words :.
  assert.deepEqual(read('a:*b*'), [t('a'), mark('strong', 'b')]);
  assert.deepEqual(read('a\\:*b*'), [t('a:'), mark('strong', 'b')]);
  assert.deepEqual(read('x,/y/ z'), [t('x,'), mark('em', 'y'), t(' z')]);
  assert.deepEqual(read('a?`x`'), [t('a?'), mark('code', 'x')]);
  assert.deepEqual(read('“*x*”'), [t('“'), mark('strong', 'x'), t('”')]);
  assert.deepEqual(read('so—_u_'), [t('so—'), mark('underline', 'u')]);
  // A symbol outside the BMP is read whole, and leads as any sign does.
  assert.deepEqual(read('😀*b*'), [t('😀'), mark('strong', 'b')]);
  // Inside a mark's words too.
  assert.deepEqual(read('*a ?/b/*'), [{ type: 'strong', children: [t('a ?'), mark('em', 'b')] }]);
});

test('a letter, a digit or a / or - that ends no mark still keeps an opener after it as text', () => {
  assert.deepEqual(read('a*b*'), [t('a*b*')]);
  assert.deepEqual(read('2*3*'), [t('2*3*')]);
  assert.deepEqual(read('é*b*'), [t('é*b*')]);
  // A letter outside the BMP is read as one character, never as two halves that are not letters.
  assert.deepEqual(read('𝐀*b*'), [t('𝐀*b*')]);
  assert.deepEqual(read('𝐀`x`'), [t('𝐀`x`')]);
  assert.deepEqual(read('a/b/ x --c- y'), [t('a/b/ x --c- y')]);
  assert.deepEqual(read('foo-`bar`'), [t('foo-`bar`')]);
  assert.deepEqual(read('https://a/`x`'), [t('https://a/`x`')]);
  // An escaped sign leads, as before.
  assert.deepEqual(read('x \\-*b*'), [t('x -'), mark('strong', 'b')]);
});

test('many signs, each before a mark, read in linear time', () => {
  const n = 40_000;
  const doc = underBudget(1000, () => fromNorg(`${'x ?*b* “/i/” '.repeat(n)}end`));
  const content = doc.doc.blocks[0].content;
  assert.equal(content.filter((node) => node.type === 'strong').length, n);
  assert.equal(content.filter((node) => node.type === 'em').length, n);
});

test('code a / or - mark ends right before, holding a sign, then more code, reads back as written (/a/`?`. `b`)', () => {
  // As toNorg writes it: the closing ` after the ? closes the first code, and never opens code to the last `.
  for (const type of ['em', 'strikethrough', 'strong', 'underline']) {
    for (const sign of ['?', '.', ':', '!', '—']) {
      const content = [mark(type, 'a'), mark('code', sign), t('. '), mark('code', 'b')];
      const norg = toNorg({ blocks: [{ type: 'paragraph', content }] }, { body: true });
      assert.deepEqual(read(norg), content, `${type} then code ${sign}: ${norg}`);
    }
  }
  assert.deepEqual(read('/a/`?`. `b`'), [mark('em', 'a'), mark('code', '?'), t('. '), mark('code', 'b')]);
  assert.deepEqual(read('-a-`?`. `b`'), [mark('strikethrough', 'a'), mark('code', '?'), t('. '), mark('code', 'b')]);
  assert.deepEqual(read('*a*`?`. `b`'), [mark('strong', 'a'), mark('code', '?'), t('. '), mark('code', 'b')]);
  // A / or - that ends no mark still leaves the code after it as text, and what follows reads as before.
  assert.deepEqual(read('foo-`bar`'), [t('foo-`bar`')]);
  assert.deepEqual(read('https://a/`x`'), [t('https://a/`x`')]);
  assert.deepEqual(read('foo-`?`. `b`'), [t('foo-`?`. '), mark('code', 'b')]);
});

test('many italic runs, each before code holding a sign, read in linear time', () => {
  const n = 40_000;
  const doc = underBudget(1000, () => fromNorg(`${'/a/`?`. `b` '.repeat(n)}end`));
  const content = doc.doc.blocks[0].content;
  assert.equal(content.filter((node) => node.type === 'em').length, n);
  assert.equal(content.filter((node) => node.type === 'code').length, 2 * n);
});

test('free-form code holding a ` right after a / or - mark reads back whole, and no ` inside it opens code (/a/`|?`y|`)', () => {
  for (const type of ['em', 'strikethrough', 'strong', 'underline']) {
    for (const value of ['?`y', 'x-`y` z', 'a/`b`/c']) {
      const content = [mark(type, 'a'), mark('code', value), t('. '), mark('code', 'b')];
      const norg = toNorg({ blocks: [{ type: 'paragraph', content }] }, { body: true });
      assert.deepEqual(read(norg), content, `${type} then code ${value}: ${norg}`);
    }
  }
  assert.deepEqual(read('/a/`|?`y|`'), [mark('em', 'a'), mark('code', '?`y')]);
  assert.deepEqual(read('-a-`|?`y|`. `b`'), [mark('strikethrough', 'a'), mark('code', '?`y'), t('. '), mark('code', 'b')]);
  // A ` after a - inside the code never pulls the guard back, so the code's own closer opens nothing.
  assert.deepEqual(read('/a/`|x-`y` z|`. `b`'), [mark('em', 'a'), mark('code', 'x-`y` z'), t('. '), mark('code', 'b')]);
  // As on main: a / or - that ends no mark leaves the code after it as text.
  assert.deepEqual(read('foo-`bar`'), [t('foo-`bar`')]);
  assert.deepEqual(read('https://a/`x`'), [t('https://a/`x`')]);
  assert.deepEqual(read('foo-`|?`y|`. `b`'), [t('foo-`|?`y|`. '), mark('code', 'b')]);
});

test('code ending in / or - after a / or - mark holds no ` past its closer, so a sign still leads code after it (/a/`x-`. ?`b`)', () => {
  for (const type of ['em', 'strikethrough', 'strong', 'underline']) {
    for (const value of ['x-', 'x/', '?`y-', 'x-`y` z-']) {
      const content = [mark(type, 'a'), mark('code', value), t('. ?'), mark('code', 'b')];
      const norg = toNorg({ blocks: [{ type: 'paragraph', content }] }, { body: true });
      assert.deepEqual(read(norg), content, `${type} then code ${value}: ${norg}`);
    }
  }
  assert.deepEqual(read('/a/`x-`. ?`b`'), [mark('em', 'a'), mark('code', 'x-'), t('. ?'), mark('code', 'b')]);
  assert.deepEqual(read('/a/`x/`. ?`b`'), [mark('em', 'a'), mark('code', 'x/'), t('. ?'), mark('code', 'b')]);
  assert.deepEqual(read('-a-`x-`. ?`b`'), [mark('strikethrough', 'a'), mark('code', 'x-'), t('. ?'), mark('code', 'b')]);
  assert.deepEqual(read('/a/`|x-`y` z|`. ?`b`'), [mark('em', 'a'), mark('code', 'x-`y` z'), t('. ?'), mark('code', 'b')]);
  // The earlier holds stay: a ` inside the waiting code, or a sign before its closer, opens nothing.
  assert.deepEqual(read('/a/`|?`y|`'), [mark('em', 'a'), mark('code', '?`y')]);
  assert.deepEqual(read('/a/`?`. `b`'), [mark('em', 'a'), mark('code', '?'), t('. '), mark('code', 'b')]);
});
