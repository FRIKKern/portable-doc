// toMarkua: a struck run that is also bold or italic is written as the spans its marks are, so it joins the
// bold or italic beside it. Written as a leaf of its own, a bold struck a beside a bold b was **~~a~~****b**,
// which Markua reads back with a literal ** between the words, and the bold around both lost.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromMarkua } from './markua-import.js';
import { toMarkua } from './markua.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const write = (...content) => toMarkua({ blocks: [{ type: 'paragraph', content }] });
const content = (src) => fromMarkua(src).doc.blocks[0].content;
const words = (nodes) => nodes.map((n) => n.value ?? words(n.children ?? [])).join('');
const S = { type: 'strikethrough' };
const strong = (...children) => ({ type: 'strong', children });
const em = (...children) => ({ type: 'em', children });
const struck = (v) => ({ ...S, children: [t(v)] });

test('a bold struck run beside a bold run is one bold span', () => {
  assert.equal(write(t('a', ['bold', 'strike']), t('b', ['bold'])), '**~~a~~b**\n');
  assert.deepEqual(content(write(t('a', ['bold', 'strike']), t('b', ['bold']))), [strong(struck('a'), t('b'))]);
  assert.deepEqual(content(write(t('a', ['bold']), t('b', ['bold', 'strike']))), [strong(t('a'), struck('b'))]);
  assert.deepEqual(content(write(t('a', ['bold']), t('b', ['bold', 'strike']), t('c', ['bold']))), [strong(t('a'), struck('b'), t('c'))]);
});

test('two bold struck runs side by side read back as bold, with no literal ** between', () => {
  const src = write(t('a', ['bold', 'strike']), t('b', ['bold', 'strike']));
  assert.equal(src, '**~~a~~~~b~~**\n');
  assert.deepEqual(content(src), [strong(struck('a'), struck('b'))]);
});

test('italic struck runs join the italic beside them too', () => {
  assert.deepEqual(content(write(t('a', ['italic']), t('b', ['italic', 'strike']))), [em(t('a'), struck('b'))]);
  assert.deepEqual(content(write(t('a', ['italic', 'strike']), t('b', ['italic', 'strike']))), [em(struck('a'), struck('b'))]);
});

test('a lone struck bold run is written as before, its marks in their own order', () => {
  assert.equal(write(t('x '), t('a', ['bold', 'strike']), t(' y')), 'x **~~a~~** y\n');
  assert.equal(write(t('a', ['strike', 'bold'])), '~~**a**~~\n');
  assert.equal(write(t('a', ['bold', 'italic']), t('b', ['italic', 'bold'])), '***ab***\n');
});

test('the words read back whole whatever the mix of bold, or italic, with a strike in it', () => {
  for (const mark of ['bold', 'italic']) {
    const kinds = [[mark], [mark, 'strike']];
    for (const a of kinds) for (const b of kinds) {
      const src = write(t('a', a), t('b', b), t('c', a));
      assert.equal(words(content(src)), 'abc', `${a} then ${b}: ${src}`);
    }
  }
});

test('many bold runs with struck ones between are written in linear time', () => {
  const runs = [];
  for (let i = 0; i < 20000; i++) runs.push(t(`w${i} `, i % 2 ? ['bold', 'strike'] : ['bold']));
  const doc = { blocks: [{ type: 'paragraph', content: runs }] };
  toMarkua(doc);
  underBudget(1000, () => toMarkua(doc));
});
