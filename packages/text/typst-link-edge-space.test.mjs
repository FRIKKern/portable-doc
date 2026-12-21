// toTypst: a space at the edge of a link's words is written beside the link, not dropped inside it, as a
// text effect's spaces are. Typst's #link("url")[words] would hold them trimmed, so a, then a link to " b",
// then c read back as abc, the words run together.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromTypst } from './typst-import.js';
import { toTypst } from './typst.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const a = (href, ...children) => ({ type: 'link', href, children });
const p = (...content) => ({ type: 'paragraph', content });
const write = (...content) => toTypst({ blocks: [p(...content)] });
const U = 'https://e.x/a';
// The words of the first block read back, marks and all, flattened to one string.
const words = (nodes) => nodes.map((n) => n.value ?? words(n.children ?? [])).join('');
const content = (src) => fromTypst(src).doc.blocks[0].content;
const back = (src) => words(content(src));

test('a space that opens or closes a link node\'s words is written beside the link', () => {
  assert.equal(write(t('a'), a(U, t(' b')), t('c')), `a #link("${U}")[b]c\n`);
  assert.equal(write(t('a'), a(U, t('b ')), t('c')), `a#link("${U}")[b] c\n`);
  assert.equal(write(t('a'), a(U, t(' b ')), t('c')), `a #link("${U}")[b] c\n`);
  assert.equal(back(write(t('a'), a(U, t(' b')), t('c'))), 'a bc');
  assert.equal(back(write(t('a'), a(U, t('b ')), t('c'))), 'ab c');
  assert.equal(back(write(t('a'), a(U, t(' b ')), t('c'))), 'a b c');
});

test('the link reads back as itself, its words without the space', () => {
  assert.deepEqual(content(write(t('a'), a(U, t(' b ')), t('c'))), [
    { type: 'text', value: 'a ' },
    { type: 'link', href: U, children: [{ type: 'text', value: 'b' }] },
    { type: 'text', value: ' c' },
  ]);
});

test('a link mark on a text with an edge space keeps the space too', () => {
  const linked = (v) => ({ type: 'text', value: v, marks: [{ type: 'link', attrs: { href: U } }] });
  assert.equal(write(t('a'), linked(' b '), t('c')), `a #link("${U}")[b] c\n`);
  assert.equal(back(write(t('a'), linked(' b '), t('c'))), 'a b c');
});

test('marked, emoji and many-word link words keep their edge spaces outside', () => {
  assert.equal(back(write(t('x'), a(U, t(' bold ', ['bold'])), t('y'))), 'x bold y');
  assert.equal(write(t('x'), a(U, t(' 😀 ')), t('y')), `x #link("${U}")[😀] y\n`);
  assert.equal(back(write(t('x'), a(U, t(' 😀 ')), t('y'))), 'x 😀 y');
  assert.equal(back(write(t('x'), a(U, t(' one'), t(' two ', ['italic'])), t('y'))), 'x one two y');
});

test('a link to a heading of this doc keeps its edge spaces outside as well', () => {
  const doc = { blocks: [{ type: 'heading', level: 2, id: 'sec', content: [t('Sec')] }, p(t('see'), a('#sec', t(' it ')), t('now'))] };
  const out = toTypst(doc);
  assert.ok(out.includes('see #link(<sec>)[it] now'), out);
});

test('links without edge spaces, and links of no words, are written as before', () => {
  assert.equal(write(t('a '), a(U, t('b')), t(' c')), `a #link("${U}")[b] c\n`);
  assert.equal(write(a(U, t('b'))), `#link("${U}")[b]\n`);
  assert.equal(write(t('a'), a(U, t('')), t('c')), `a#link("${U}")c\n`);
});

test('a paragraph of many links with edge spaces is written in linear time', () => {
  const n = 20000;
  const doc = { blocks: [p(...Array.from({ length: n }, (_, i) => a(`${U}${i}`, t(` w${i} `))))] };
  const out = underBudget(400, () => toTypst(doc));
  assert.ok(out.startsWith(`#link("${U}0")[w0]  #link("${U}1")[w1]`), out.slice(0, 80));
  assert.equal(out.split('#link(').length - 1, n);
});
