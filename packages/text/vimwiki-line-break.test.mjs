// A line break, as a hardBreak or a \n in the words, is written <br> by toVimwiki, and fromVimwiki reads
// <br> back as the \n, so a paragraph, item, quote or cell with a break in it reads back with the break:
// before, a hardBreak read back as the words "a<br> b" and a \n as a space. The spaces after a break are kept,
// and a break at a paragraph's edge, or alone, is not cut with the spaces there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromVimwiki } from './vimwiki-import.js';
import { toVimwiki } from './writers/vimwiki.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const read = (s) => {
  const { doc } = fromVimwiki(s);
  assert.equal(validate(doc).ok, true, s);
  return doc.blocks;
};
const round = (blocks) => read(toVimwiki(blocks));

test('a hardBreak toVimwiki writes as <br> reads back as a line break, not as the words <br>', () => {
  assert.equal(toVimwiki([p(t('a'), { type: 'hardBreak' }, t('b'))]), 'a<br>\nb\n');
  assert.deepEqual(round([p(t('a'), { type: 'hardBreak' }, t('b'))]), [p(t('a\nb'))]);
});

test('a \\n in the words is written <br>, so it reads back as itself, not as a space', () => {
  assert.equal(toVimwiki([p(t('a\nb'))]), 'a<br>\nb\n');
  assert.deepEqual(round([p(t('a\nb'))]), [p(t('a\nb'))]);
  assert.deepEqual(round([p(t('a\n\nb'))]), [p(t('a\n\nb'))]);
  // Inside a mark, beside emoji and an address, which ends before the <br>.
  assert.deepEqual(round([p({ type: 'strong', children: [t('😀\n😀')] }, t(' x https://e.x/a\ny'))]), [
    p({ type: 'strong', children: [t('😀\n😀')] }, t(' x '), { type: 'link', href: 'https://e.x/a', children: [t('https://e.x/a')] }, t('\ny')),
  ]);
});

test('a break in a list item, a quote and a table cell reads back', () => {
  const blocks = [
    { type: 'list', ordered: false, items: [[t('one\ntwo')], [t('- x\n1. y')]] },
    { type: 'blockquote', content: [t('q1\nq2')] },
    { type: 'table', rows: [[[t('c1\nc2')], [t('d')]]] },
  ];
  const back = round(blocks);
  assert.deepEqual(back[0].items[0], [t('one\ntwo')]);
  assert.deepEqual(back[0].items[1], [{ type: 'code', value: '-' }, t(' x\n'), { type: 'code', value: '1.' }, t(' y')]);
  assert.deepEqual(back[1], { type: 'blockquote', content: [t('q1\nq2')] });
  assert.deepEqual(back[2].rows, [[[t('c1\nc2')], [t('d')]]]);
});

test('fromVimwiki reads <br>, <br/>, <br /> and <BR> as a break; the words <br> and code holding one stay words', () => {
  for (const br of ['<br>', '<br/>', '<br />', '<BR>']) {
    assert.deepEqual(read(`a${br}b\n`), [p(t('a\nb'))]);
    assert.deepEqual(read(`a${br}\nb\n`), [p(t('a\nb'))]);
  }
  assert.deepEqual(read('a `<br>` b\n'), [p(t('a '), { type: 'code', value: '<br>' }, t(' b'))]);
  assert.deepEqual(read('a <bra> b\n'), [p(t('a <bra> b'))]);
  // The words <br> are escaped by toVimwiki, so they never read back as a break.
  assert.deepEqual(round([p(t('<br>'))]), [p({ type: 'code', value: '<' }, t('br'), { type: 'code', value: '>' })]);
});

test('the spaces after a break are kept, written on the break\'s line and read back', () => {
  assert.equal(toVimwiki([p(t('a\n b'))]), 'a<br> b\n');
  assert.equal(toVimwiki([p(t('a\n  b'))]), 'a<br>  b\n');
  assert.deepEqual(round([p(t('a\n b'))]), [p(t('a\n b'))]);
  assert.deepEqual(round([p(t('a\n  b'))]), [p(t('a\n  b'))]);
  assert.deepEqual(round([p(t('a'), { type: 'hardBreak' }, t('  b'))]), [p(t('a\n  b'))]);
  assert.deepEqual(round([{ type: 'list', items: [[t('a\n  b')]] }])[0].items, [[t('a\n  b')]]);
  // As written by hand: the spaces after a <br> in a line are the words'; at a line's end the next line follows with no space.
  assert.deepEqual(read('a<br>   b\n'), [p(t('a\n   b'))]);
  assert.deepEqual(read('a<br>\nb\n'), [p(t('a\nb'))]);
  assert.deepEqual(read('a<br> \t\nb\n'), [p(t('a\nb'))]);
  assert.deepEqual(read('a\nb\n'), [p(t('a b'))]);
});

test('a break at a paragraph\'s start or end, or alone, is kept: only spaces are cut at the edges', () => {
  assert.equal(toVimwiki([p({ type: 'hardBreak' })]), '<br>\n');
  assert.deepEqual(round([p({ type: 'hardBreak' })]), [p(t('\n'))]);
  assert.deepEqual(round([p({ type: 'hardBreak' }, t('a'), { type: 'hardBreak' })]), [p(t('\na\n'))]);
  assert.deepEqual(round([p(t('\na\n'))]), [p(t('\na\n'))]);
  assert.deepEqual(read('  a  \n'), [p(t('a'))]);
});

test('100,000 breaks are written and read back in linear time', () => {
  const words = `a${'\nb'.repeat(100_000)}`;
  const written = underBudget(250, () => toVimwiki([p(t(words))]));
  assert.equal(written, `a${'<br>\nb'.repeat(100_000)}\n`);
  const back = underBudget(500, () => fromVimwiki(written).doc.blocks);
  assert.deepEqual(back, [p(t(words))]);
  // A break then 100,000 spaces, and a line of 100,000 space runs that ends in a <br>.
  const spaced = `a\n${' '.repeat(100_000)}b`;
  assert.deepEqual(underBudget(250, () => read(toVimwiki([p(t(spaced))]))), [p(t(spaced))]);
  assert.deepEqual(underBudget(250, () => read(`${'a  '.repeat(100_000)}<br>  \nb\n`)), [p(t(`${'a  '.repeat(100_000)}\nb`))]);
  // Many < that are no break: each is tried once.
  assert.deepEqual(underBudget(250, () => fromVimwiki(`${'<b'.repeat(100_000)}\n`).doc.blocks), [p(t('<b'.repeat(100_000)))]);
});
