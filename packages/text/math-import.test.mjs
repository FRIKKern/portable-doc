// Equations come back from Markdown: a ```math fence imports as a display equation and a paragraph
// that is only $`tex`$ as an inline one, the two forms toMarkdown writes, so round-trip mode keeps
// both. A blank math fence, a span among other words and other fences read as before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, toMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const read = (md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true }, md);
  return blocks;
};
const DISPLAY = { type: 'equation', tex: 'E = mc^2', display: true };
const INLINE = { type: 'equation', tex: 'x^2' };

test('a math fence is a display equation, and a paragraph of only $`tex`$ an inline one', () => {
  assert.deepEqual(read('```math\nE = mc^2\n```'), [DISPLAY]);
  assert.deepEqual(read('$`x^2`$'), [INLINE]);
  assert.deepEqual(read('# Notes\n\n$`a<b`$\n\nAfter.'), [
    { type: 'heading', level: 1, content: [t('Notes')] },
    { type: 'equation', tex: 'a<b' },
    { type: 'paragraph', content: [t('After.')] },
  ]);
});

test('both equation forms come back from their own Markdown, and round-trip mode loses neither', () => {
  for (const eq of [DISPLAY, INLINE, { type: 'equation', tex: '\\frac{a}{b}\n+ `c`', display: true }, { type: 'equation', tex: '`n` + 1' }]) {
    assert.deepEqual(fromMarkdown(toMarkdown([eq])), [eq], eq.tex);
    const { markdown, lost } = toMarkdown([eq], { mode: 'round-trip' });
    assert.deepEqual([lost, fromMarkdown(markdown)], [[], [eq]], eq.tex);
  }
});

test('a blank math fence, a $`…`$ span among words and other fences read as before', () => {
  assert.deepEqual(read('```math\n```'), [{ type: 'code', value: '', lang: 'math' }]);
  assert.deepEqual(read('a $`x`$ b'), [{ type: 'paragraph', content: [t('a $'), { type: 'code', value: 'x' }, t('$ b')] }]);
  assert.deepEqual(read('```python\nx = 1\n```'), [{ type: 'code', value: 'x = 1', lang: 'python' }]);
  assert.notEqual(read('$`   `$')[0]?.type, 'equation');
});
