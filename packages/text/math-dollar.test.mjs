// Dollar maths as GitHub, Obsidian, Jupyter and Pandoc write it: $$…$$ alone is a display equation,
// $…$ among words an inline equation node by Pandoc's rule, so prices, escaped dollars and code stay
// as they are; toMarkdown with math: 'dollar' writes both back so, and they read back the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, toMarkdown } from './index.js';

const read = (md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true }, md);
  return blocks;
};
const t = (value) => ({ type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content });
const eq = (tex) => ({ type: 'equation', tex });
const integral = { type: 'equation', tex: '\\int_0^1 x\\,dx', display: true };
const DOLLAR = { math: 'dollar' };

test('$$…$$ alone, on one line or across three, is a display equation; $x$ alone an inline one', () => {
  assert.deepEqual(read('$$\\int_0^1 x\\,dx$$'), [integral]);
  assert.deepEqual(read('$$\n\\int_0^1 x\\,dx\n$$'), [integral]);
  assert.deepEqual(read('$x^2$'), [eq('x^2')]);
});

test('$…$ among words is an inline equation node', () => {
  assert.deepEqual(read('energy $E=mc^2$ here'), [para(t('energy '), eq('E=mc^2'), t(' here'))]);
  assert.deepEqual(read('**$a$** and $b\\$c$'), [para({ type: 'strong', children: [eq('a')] }, t(' and '), eq('b\\$c'))]);
});

test('prices, escaped dollars, a $ before a digit, unclosed $$ and code stay as they are', () => {
  assert.deepEqual(read('it costs $5 and $10'), [para(t('it costs $5 and $10'))]);
  assert.deepEqual(read('\\$x$'), [para(t('$x$'))]);
  assert.deepEqual(read('$ x$ and $x $'), [para(t('$ x$ and $x $'))]);
  assert.deepEqual(read('from $a$5 on'), [para(t('from $a$5 on'))]);
  assert.deepEqual(read('a $$ b'), [para(t('a $$ b'))]);
  assert.deepEqual(read('`$x$`'), [para({ type: 'code', value: '$x$' })]);
  assert.deepEqual(read('```\n$x$\n```'), [{ type: 'code', value: '$x$' }]);
  assert.deepEqual(read('$`x^2`$'), [eq('x^2')]);
});

test("toMarkdown with math: 'dollar' writes $$ and $, and they read back the same", () => {
  const blocks = [integral, eq('x^2'), para(t('energy '), eq('E=mc^2'), t(' here'))];
  const md = toMarkdown(blocks, DOLLAR);
  assert.equal(md, '$$\n\\int_0^1 x\\,dx\n$$\n\n$x^2$\n\nenergy $E=mc^2$ here\n');
  assert.deepEqual(read(md), blocks);
  assert.deepEqual(toMarkdown(blocks, { mode: 'round-trip', ...DOLLAR }).lost, []);
  // A doc's meta asks for it too; the default stays ```math and $`…`$.
  assert.equal(toMarkdown({ meta: { math: 'dollar' }, blocks: [integral] }), toMarkdown([integral], DOLLAR));
  assert.equal(toMarkdown([integral, eq('x^2')]), '```math\n\\int_0^1 x\\,dx\n```\n\n$`x^2`$\n');
  assert.throws(() => toMarkdown(blocks, { math: 'tex' }), TypeError);
});

test('TeX that would not read back as dollars keeps its fence or code form', () => {
  const blocks = [{ type: 'equation', tex: 'a\n- b', display: true }, eq('a $ b'), para(eq('x'), t('5'))];
  const md = toMarkdown(blocks, DOLLAR);
  assert.ok(md.startsWith('```math\na\n- b\n```\n\n$`a $ b`$\n\n$`x`$5'), md);
  assert.deepEqual(read(md).slice(0, 2), blocks.slice(0, 2));
});

test('dollars in text are escaped where they could open maths, so text reads back as text', () => {
  for (const s of ['$x$ costs $5', 'US$ 4 and 5$', 'a $`b`$ c', 'it costs $5 and $10']) {
    const blocks = [para(t(s))];
    assert.deepEqual(read(toMarkdown(blocks)), blocks, s);
    assert.deepEqual(read(toMarkdown(blocks, DOLLAR)), blocks, s);
  }
  assert.equal(toMarkdown([para(t('it costs $5 and $10'))]), 'it costs $5 and $10\n');
});
