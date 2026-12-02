// Dollar maths as GitHub, Obsidian, Jupyter and Pandoc notes write it: $$…$$ alone is a display
// equation, $…$ among words an inline one by Pandoc's rule, so prices and \$ stay text; and
// toMarkdown's math: 'dollar' writes them back so, as import reads them.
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
const integral = { type: 'equation', tex: '\\int_0^1 x\\,dx', display: true };
const energy = para(t('energy '), { type: 'equation', tex: 'E=mc^2' }, t(' here'));

test('$$…$$ alone, on one line or across three, is a display equation', () => {
  assert.deepEqual(read('$$\\int_0^1 x\\,dx$$'), [integral]);
  assert.deepEqual(read('$$\n\\int_0^1 x\\,dx\n$$'), [integral]);
  assert.deepEqual(read('Before.\n\n$$\n\\int_0^1 x\\,dx\n$$\n\nAfter.'), [para(t('Before.')), integral, para(t('After.'))]);
});

test('$…$ among words is an inline equation, and $x$ alone an inline equation block', () => {
  assert.deepEqual(read('energy $E=mc^2$ here'), [energy]);
  assert.deepEqual(read('$x^2$'), [{ type: 'equation', tex: 'x^2' }]);
  assert.deepEqual(read('a **$x$** b'), [para(t('a '), { type: 'strong', children: [{ type: 'equation', tex: 'x' }] }, t(' b'))]);
});

test('prices, escaped dollars, spaced dollars and code stay as they are', () => {
  assert.deepEqual(read('it costs $5 and $10'), [para(t('it costs $5 and $10'))]);
  assert.deepEqual(read('$5 and $10'), [para(t('$5 and $10'))]);
  assert.deepEqual(read('\\$x$'), [para(t('$x$'))]);
  assert.deepEqual(read('a $ x $ b'), [para(t('a $ x $ b'))]);
  assert.deepEqual(read('a $x$5 b'), [para(t('a $x$5 b'))]);
  assert.deepEqual(read('use `$x$` here'), [para(t('use '), { type: 'code', value: '$x$' }, t(' here'))]);
  assert.deepEqual(read('```\n$$x$$\n```'), [{ type: 'code', value: '$$x$$' }]);
  // GitHub's $`x`$ keeps its own rules: alone an equation, among words inline code.
  assert.deepEqual(read('a $`x`$ b'), [para(t('a $'), { type: 'code', value: 'x' }, t('$ b'))]);
});

test("toMarkdown with math: 'dollar' writes $$ and $, and they read back the same", () => {
  const doc = [integral, energy, { type: 'equation', tex: 'x^2' }];
  const md = toMarkdown(doc, { math: 'dollar' });
  assert.equal(md, '$$\n\\int_0^1 x\\,dx\n$$\n\nenergy $E=mc^2$ here\n\n$x^2$\n');
  assert.deepEqual(read(md), doc);
  assert.equal(toMarkdown({ meta: { math: 'dollar' }, blocks: doc }), md);
  assert.deepEqual(toMarkdown(doc, { math: 'dollar', mode: 'round-trip' }), { markdown: md, lost: [] });
});

test('the default stays a math fence and $`…`$, and a bad math option is a TypeError', () => {
  assert.equal(toMarkdown([integral, energy]), '```math\n\\int_0^1 x\\,dx\n```\n\nenergy $`E=mc^2`$ here\n');
  assert.equal(toMarkdown({ meta: { math: 'dollar' }, blocks: [integral] }, { math: 'fence' }), '```math\n\\int_0^1 x\\,dx\n```\n');
  assert.throws(() => toMarkdown([integral], { math: 'tex' }), TypeError);
});

test('TeX that $ would not read back falls back, and prose that would open maths is escaped', () => {
  const plus = { type: 'equation', tex: 'a\n+ b', display: true };
  assert.equal(toMarkdown([plus], { math: 'dollar' }), '```math\na\n+ b\n```\n');
  assert.equal(toMarkdown([para({ type: 'equation', tex: 'x' }, t('5'))], { math: 'dollar' }), '$`x`$5\n');
  for (const text of ['costs $x$ now', 'a $$b$$ c', '$5 and $10']) {
    assert.deepEqual(read(toMarkdown([para(t(text))])), [para(t(text))], text);
  }
  assert.equal(toMarkdown([para(t('$5 and $10'))]), '$5 and $10\n');
});
