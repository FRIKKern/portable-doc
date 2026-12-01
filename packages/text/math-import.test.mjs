// A ```math fence and a paragraph that is only $`tex`$, the two forms toMarkdown writes for an
// equation, import as equation blocks, so equations come back from Markdown.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, toMarkdown } from './index.js';

const read = (md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true }, md);
  return blocks;
};
const display = { type: 'equation', tex: 'E = mc^2', display: true };
const inline = { type: 'equation', tex: 'x^2' };

test('a math fence is a display equation and a lone $`x^2`$ paragraph an inline one', () => {
  assert.deepEqual(read('```math\nE = mc^2\n```'), [display]);
  assert.deepEqual(read('$`x^2`$'), [inline]);
  assert.deepEqual(read('$`` a`b ``$'), [{ type: 'equation', tex: 'a`b' }]);
});

test('toMarkdown then fromMarkdown gives both equation forms back, and round-trip mode loses neither', () => {
  for (const block of [display, inline, { type: 'equation', tex: '\\frac{a}{b}\n+ c', display: true }]) {
    assert.deepEqual(read(toMarkdown([block])), [block], block.tex);
    assert.deepEqual(toMarkdown([block], { mode: 'round-trip' }).lost, [], block.tex);
  }
});

test('a blank math fence stays an empty code block, a span among words stays inline code, other fences are unchanged', () => {
  assert.deepEqual(read('```math\n```'), [{ type: 'code', lang: 'math', value: '' }]);
  const [words, ...rest] = read('a $`x`$ b');
  assert.deepEqual([words.type, rest], ['paragraph', []]);
  assert.ok(words.content.some((n) => n.type === 'code' && n.value === 'x'), 'the span stays inline code');
  assert.deepEqual(read('```js\nx\n```'), [{ type: 'code', lang: 'js', value: 'x' }]);
});
