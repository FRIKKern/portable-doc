// Dollar maths, as GitHub, Obsidian, Jupyter and Pandoc write it: $$tex$$ alone is a display
// equation, $tex$ among words an inline equation node by Pandoc's rule, prices and \$ stay text,
// and toMarkdown with math: 'dollar' writes them back the same way.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, toMarkdown } from './index.js';

const read = (md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true }, md);
  return blocks;
};
const words = (value) => [{ type: 'paragraph', content: [{ type: 'text', value }] }];
const integral = { type: 'equation', tex: '\\int_0^1 x\\,dx', display: true };
const energy = {
  type: 'paragraph',
  content: [{ type: 'text', value: 'energy ' }, { type: 'equation', tex: 'E=mc^2' }, { type: 'text', value: ' here' }],
};

test('$$…$$ alone, on one line or across three, is a display equation', () => {
  assert.deepEqual(read('$$\\int_0^1 x\\,dx$$'), [integral]);
  assert.deepEqual(read('$$\n\\int_0^1 x\\,dx\n$$'), [integral]);
  assert.deepEqual(read('$$\n\\frac{a}{b}\n\\leq c\n$$'), [{ type: 'equation', tex: '\\frac{a}{b}\n\\leq c', display: true }]);
  assert.deepEqual(read('$x^2$'), [{ type: 'equation', tex: 'x^2' }]);
});

test('$tex$ among words is an inline equation node', () => {
  assert.deepEqual(read('energy $E=mc^2$ here'), [energy]);
  const [heading] = read('## Mass $m$');
  assert.deepEqual(heading.content, [{ type: 'text', value: 'Mass ' }, { type: 'equation', tex: 'm' }]);
});

test('prices, escaped dollars, spaced dollars and code stay as written', () => {
  assert.deepEqual(read('$5 and $10'), words('$5 and $10'));
  assert.deepEqual(read('it costs $5 and $10'), words('it costs $5 and $10'));
  assert.deepEqual(read('\\$x$'), words('$x$'));
  assert.deepEqual(read('a $ x$ b'), words('a $ x$ b'));
  assert.deepEqual(read('a $x $ b'), words('a $x $ b'));
  assert.deepEqual(read('`$x$`'), [{ type: 'paragraph', content: [{ type: 'code', value: '$x$' }] }]);
  assert.deepEqual(read('```js\n$$x$$\n```'), [{ type: 'code', lang: 'js', value: '$$x$$' }]);
  // The $`tex`$ form toMarkdown has always written still reads as before.
  assert.deepEqual(read('$`x^2`$'), [{ type: 'equation', tex: 'x^2' }]);
});

test("toMarkdown with math: 'dollar' writes them back as $$ and $, and they read back the same", () => {
  const blocks = [integral, { type: 'equation', tex: 'x^2' }, energy];
  const md = toMarkdown(blocks, { math: 'dollar' });
  assert.equal(md, '$$\n\\int_0^1 x\\,dx\n$$\n\n$x^2$\n\nenergy $E=mc^2$ here\n');
  assert.deepEqual(read(md), blocks);
  // A doc's meta.math asks the same; round-trip mode keeps every equation.
  assert.equal(toMarkdown({ meta: { math: 'dollar' }, blocks }), md);
  const { markdown, lost } = toMarkdown({ blocks }, { mode: 'round-trip', math: 'dollar' });
  assert.equal(markdown, md);
  assert.deepEqual(lost, []);
});

test('the default stays ```math and $`tex`$, and TeX dollars cannot carry is fenced', () => {
  assert.equal(toMarkdown([integral]), '```math\n\\int_0^1 x\\,dx\n```\n');
  assert.equal(toMarkdown([integral], { math: 'fence' }), '```math\n\\int_0^1 x\\,dx\n```\n');
  // A line that would open a list, and a $ in the TeX, keep the fence.
  for (const tex of ['a\n- b', 'a \\$ b']) {
    const block = { type: 'equation', tex, display: true };
    const md = toMarkdown([block], { math: 'dollar' });
    assert.ok(md.startsWith('```math\n'), md);
    assert.deepEqual(read(md), [block]);
  }
  assert.throws(() => toMarkdown([integral], { math: 'tex' }), TypeError);
});

test('words holding dollars are escaped so they never read back as an equation', () => {
  for (const value of ['$x$ costs $5', 'US$ and $$', 'a$b$c']) {
    assert.deepEqual(read(toMarkdown(words(value))), words(value), value);
  }
});
