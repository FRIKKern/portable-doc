// toMarkua: a struck run that is also bold or italic is written as the spans its marks are, so it joins the
// bold or italic beside it. Written as a leaf of its own, a bold struck a beside a bold b was **~~a~~****b**,
// which Markua reads back with a literal ** between the words, and the bold around both lost.
// The joined form is written only when it reads back as the same words and marks; else the runs are written as
// before, so no seam's punctuation can cost a mark the separate runs kept.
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

test('two bold struck runs side by side are one bold struck run, with no literal ** between', () => {
  const src = write(t('a', ['bold', 'strike']), t('b', ['bold', 'strike']));
  assert.equal(src, '**~~ab~~**\n');
  assert.deepEqual(content(src), [strong(struck('ab'))]);
});

test('italic struck runs join the italic beside them too', () => {
  assert.deepEqual(content(write(t('a', ['italic']), t('b', ['italic', 'strike']))), [em(t('a'), struck('b'))]);
  assert.deepEqual(content(write(t('a', ['italic', 'strike']), t('b', ['italic', 'strike']))), [em(struck('ab'))]);
});

// Each mark of each character read back, bold B, italic I, strike S: the words and marks a reader sees.
const K = { strong: 'B', em: 'I', strikethrough: 'S' };
const seen = (nodes, on = '') =>
  nodes.flatMap((n) => (n.type === 'text' ? [...n.value].map((c) => `${c}${[...new Set(on)].sort().join('')}`) : seen(n.children ?? [], on + K[n.type])));
const M = { bold: 'B', italic: 'I', strike: 'S' };
const meant = (runs) => runs.flatMap((r) => [...r.value].map((c) => `${c}${[...new Set((r.marks ?? []).map((m) => M[m]))].sort().join('')}`));
const keeps = (...runs) => assert.deepEqual(seen(content(write(...runs))), meant(runs), write(...runs));

test('no struck run makes the words beside it lose a mark they kept before', () => {
  // Italic a, bold b, bold italic c: nothing struck, written as before.
  assert.equal(write(t('a', ['italic']), t('b', ['bold']), t('c', ['bold', 'italic'])), '*a***b*****c***\n');
  keeps(t('a', ['italic']), t('b', ['bold']), t('c', ['bold', 'italic']));
  // An empty struck bold between two bold italics writes nothing and joins nothing.
  assert.equal(write(t('a', ['bold', 'italic']), t('', ['bold', 'strike']), t('c', ['bold', 'italic'])), '***a******c***\n');
  keeps(t('a', ['bold', 'italic']), t('c', ['bold', 'italic']));
  // Bold italic struck runs side by side, the first ending in punctuation: one struck run, the strike kept on both.
  for (const end of ['*', '_', '~', '.', '!']) keeps(t(`a${end}`, ['bold', 'italic', 'strike']), t('b', ['bold', 'italic', 'strike']));
});

test('a stretch that would read back with a mark lost is written as before', () => {
  // Each joined, the seams' punctuation would end a mark early; apart, as before, every mark reads back.
  assert.equal(write(t('_', ['strike', 'italic']), t('1', ['strike']), t('!', ['strike'])), '~~*\\_*~~~~1~~~~!~~\n');
  keeps(t('_', ['strike', 'italic']), t('1', ['strike']), t('!', ['strike']));
  assert.equal(write(t('.', ['bold']), t('*b', ['strike', 'italic']), t('a', ['bold', 'italic', 'strike'])), '**.**~~*\\*b*~~***~~a~~***\n');
  keeps(t('.', ['bold']), t('*b', ['strike', 'italic']), t('a', ['bold', 'italic', 'strike']));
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
  for (let i = 0; i < 10000; i++) runs.push(t(`w${i} `, i % 2 ? ['bold', 'strike'] : ['bold']));
  const doc = { blocks: [{ type: 'paragraph', content: runs }] };
  toMarkua(doc);
  underBudget(1000, () => toMarkua(doc));
});
