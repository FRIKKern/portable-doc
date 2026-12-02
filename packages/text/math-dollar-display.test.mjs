// A paragraph that is only $$ tex $$, as GitHub, Obsidian and Jupyter write display maths, imports
// as a display equation; $$ among words, an escaped \$$ and $$ in code stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, toMarkdown } from './index.js';

const read = (md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true }, md);
  return blocks;
};
const eq = (tex) => ({ type: 'equation', tex, display: true });
const types = (blocks) => blocks.map((b) => b.type);

test('$$ on one line and $$ lines around the TeX import as display equations', () => {
  assert.deepEqual(read('$$E=mc^2$$'), [eq('E=mc^2')]);
  assert.deepEqual(read('$$\n\\int_0^1 x\\,dx\n$$'), [eq('\\int_0^1 x\\,dx')]);
  assert.deepEqual(read('Intro.\n\n$$ a + b $$\n\nAfter.'), [read('Intro.')[0], eq('a + b'), read('After.')[0]]);
  assert.deepEqual(read('$$x \\\\$$'), [eq('x \\\\')], 'an escaped backslash before $$ still closes it');
});

test('$$ among words, an escaped \\$$, a blank $$ $$ and $$ in code stay text', () => {
  assert.deepEqual(types(read('costs $$5')), ['paragraph']);
  assert.deepEqual(types(read('$$ a $$ and more')), ['paragraph']);
  assert.deepEqual(types(read('$$ a \\$$')), ['paragraph']);
  assert.deepEqual(types(read('\\$$a$$')), ['paragraph']);
  assert.deepEqual(types(read('$$ $$')), ['paragraph']);
  assert.deepEqual(read('```\n$$\nx\n$$\n```'), [{ type: 'code', value: '$$\nx\n$$' }]);
  assert.deepEqual(types(read('`$$x$$`')), ['paragraph']);
});

test('the obsidian flavor writes a display equation as $$ lines that read back the same', () => {
  for (const block of [eq('E=mc^2'), eq('\\int_0^1 x\\,dx'), eq('x^2 + y^2 = r^2')]) {
    const md = toMarkdown([block], { flavor: 'obsidian' });
    assert.match(md, /^\$\$\n[^]*\n\$\$\n?$/, block.tex);
    assert.deepEqual(read(md), [block], block.tex);
  }
});
