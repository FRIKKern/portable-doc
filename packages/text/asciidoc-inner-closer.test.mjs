// SPDX-License-Identifier: Apache-2.0
// toAsciiDoc and a mark's own character inside its words: fromAsciiDoc (as Asciidoctor) closes a single
// *…*, _…_ or #…# at the first * _ or # with no space before it and no word after it, a backslash
// before it no help (its \ is the non-space). So a doc's own * _ or # with no word after it, inside a
// single mark written with it, is written as a character reference, and the mark reads back whole:
// bold a*.b no longer reads back as bold a then the words .b*.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromAsciiDoc } from './asciidoc-import.js';
import { toAsciiDoc } from './asciidoc.js';

const t = (value) => ({ type: 'text', value });
const mark = (type, ...children) => ({ type, children });
const p = (...content) => ({ type: 'paragraph', content });
const write = (...content) => toAsciiDoc({ blocks: [p(...content)] });
const back = (adoc) => fromAsciiDoc(adoc).doc.blocks;

test("a mark's own character with no word after it, inside the mark, is a reference and the mark reads back whole", () => {
  for (const [type, value, written] of [
    ['strong', 'a*.b', '*a&#42;.b*'],
    ['strong', 'a* b', '*a&#42; b*'],
    ['strong', '*.', '*&#42;.*'],
    ['strong', '*^', '*&#42;^*'],
    ['strong', 'a *.b', '*a &#42;.b*'],
    ['strong', 'x*😀', '*x&#42;😀*'],
    ['em', 'a_.b', '_a&#95;.b_'],
    ['em', '_)', '_&#95;)_'],
    ['strikethrough', 'a#.b', '[.line-through]#a&#35;.b#'],
  ]) {
    const content = [t('x '), mark(type, t(value)), t(' y')];
    const out = write(...content);
    assert.equal(out, `x ${written} y\n`, value);
    assert.deepEqual(back(out), [p(...content)], value);
  }
});

test('one in a mark inside another mark written with it reads back whole, the inner mark too', () => {
  const content = [mark('em', mark('strong', t('_}`')))];
  const out = write(...content);
  assert.equal(out, '_**&#95;}`**_\n');
  assert.deepEqual(back(out), [p(...content)]);
  const after = [mark('strong', t('a*'), mark('em', t('b')), t('.c'))];
  assert.deepEqual(back(write(...after)), [p(mark('strong', t('a*'), mark('em', t('b')), t('.c')))]);
});

test('one a word follows, a pair mark, or words outside any mark are written as before', () => {
  assert.equal(write(mark('em', t('a_b'))), '_a_b_\n');
  assert.equal(write(mark('strong', t('*a'))), '*\\*a*\n');
  assert.equal(write(t('a'), mark('strong', t('b*.c'))), 'a**b*.c**\n');
  assert.equal(write(t('a*.b')), 'a*.b\n');
  for (const content of [[mark('strong', t('*a'))], [t('a'), mark('strong', t('b*.c'))], [t('a*.b')]]) assert.deepEqual(back(write(...content)), [p(...content)]);
});

test('a long mark of its own characters writes in linear time and reads back whole', () => {
  const value = 'a*. '.repeat(25_000).trim();
  const content = [mark('strong', t(value))];
  const out = underBudget(250, () => write(...content));
  assert.deepEqual(back(out), [p(...content)]);
});
