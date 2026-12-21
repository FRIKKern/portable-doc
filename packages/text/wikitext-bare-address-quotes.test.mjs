// SPDX-License-Identifier: Apache-2.0
// Wikitext import: a bare address ends before '' or more. MediaWiki reads a run's quotes as <i> or <b>
// before it reads bare addresses, so https://a.b/c'''x''' is the address https://a.b/c then a bold x.
// The import read the quotes and the marked words into the address, so a bare address that toWikitext
// writes just before a bold or italic read back as one link to https://a.b/c'''x and a stray '''.
// One ' stays the address's, as in MediaWiki.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromWikitext } from './wikitext-import.js';
import { toWikitext } from './wikitext.js';

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => ({ type: 'link', href, children: [{ type: 'text', value: href }] });
const read = (src) => fromWikitext(src).doc.blocks;

test('a bare address just before bold or italic ends at the quotes', () => {
  assert.deepEqual(read("see https://a.b/c'''x''' now\n"), [p(t('see '), link('https://a.b/c'), { type: 'strong', children: [t('x')] }, t(' now'))]);
  assert.deepEqual(read("https://a.b/c''x'' y\n"), [p(link('https://a.b/c'), { type: 'em', children: [t('x')] }, t(' y'))]);
  assert.deepEqual(read("https://a.b/c'''''x'''''\n"), [p(link('https://a.b/c'), { type: 'strong', children: [{ type: 'em', children: [t('x')] }] })]);
});

test('toWikitext output of an address then a marked word reads back as the link and the mark', () => {
  const back = (content) => read(toWikitext([p(...content)]));
  assert.deepEqual(back([t('see https://a.b/c'), t('x', 'strong')]), [p(t('see '), link('https://a.b/c'), { type: 'strong', children: [t('x')] })]);
  assert.deepEqual(back([t('https://a.b/c'), t('x', 'em'), t(' y')]), [p(link('https://a.b/c'), { type: 'em', children: [t('x')] }, t(' y'))]);
  assert.deepEqual(back([t('https://a.b/c'), t('^', 'strong')]), [p(link('https://a.b/c'), { type: 'strong', children: [t('^')] })]);
});

test("one ' stays in the address, and a trailing ' is still left out", () => {
  assert.deepEqual(read("https://a.b/it's/x ok\n"), [p(link("https://a.b/it's/x"), t(' ok'))]);
  assert.deepEqual(read("https://a.b/c' ok\n"), [p(link('https://a.b/c'), t("' ok"))]);
  assert.deepEqual(read("https://a.b/c'd''e''\n"), [p(link("https://a.b/c'd"), { type: 'em', children: [t('e')] })]);
});

test('an unclosed run of quotes still ends the address', () => {
  assert.deepEqual(read("https://a.b/c''x\n"), [p(link('https://a.b/c'), t("''x"))]);
});

test('quotes inside [url words] and in code are unchanged', () => {
  assert.deepEqual(read("[https://a.b/c words]''x''\n"), [p({ type: 'link', href: 'https://a.b/c', children: [t('words')] }, { type: 'em', children: [t('x')] })]);
  // toWikitext writes a doc's own quotes in <nowiki>, so code and link words holding them read back whole.
  const back = (content) => read(toWikitext([p(...content)]));
  assert.deepEqual(back([{ type: 'code', value: "https://a.b/c''x''" }]), [p({ type: 'code', value: "https://a.b/c''x''" })]);
  const words = { type: 'link', href: 'https://q.r', children: [t("see https://a.b/c'''x'''")] };
  assert.deepEqual(back([words]), [p(words)]);
});

test("long runs of ' after an address, and many addresses with quotes, read in linear time", () => {
  const n = 100_000;
  const quotes = underBudget(300, () => read(`https://a${"a'".repeat(n)}\n`));
  assert.equal(quotes[0].content[0].href, `https://a${"a'".repeat(n - 1)}a`);
  underBudget(300, () => read(`https://a${"'".repeat(n)}\n`));
  underBudget(600, () => read(`${"https://a.b/c''x'' ".repeat(n / 20)}\n`));
});
