import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromMarkdown, toMarkdown } from './index.js';

const para = (content) => [{ type: 'paragraph', content }];
const code = (value) => ({ type: 'code', value });
const read = (blocks) => fromMarkdown(toMarkdown(blocks))[0].content;

// `a` then `b` was written `a``b`: CommonMark reads the `` as no closer, so it came back as the one
// code span a``b, two backticks the doc never had.
test('two code runs side by side read back as their words, with no backticks added', () => {
  assert.equal(toMarkdown(para([code('a'), code('b')])), '`ab`\n');
  assert.deepEqual(read(para([code('a'), code('b')])), [code('ab')]);
  const marked = (value) => ({ type: 'text', value, marks: ['code'] });
  assert.deepEqual(read(para([marked('x'), marked('y'), marked('z')])), [code('xyz')]);
});

test('code runs holding backticks or spaces side by side keep every character', () => {
  assert.deepEqual(read(para([code('a`'), code('`b')])), [code('a``b')]);
  assert.deepEqual(read(para([code(' a'), code('b ')])), [code(' ab ')]);
});

test('code runs under different marks stay apart, as their marks part them', () => {
  const blocks = para([{ type: 'text', value: 'a', marks: ['code', 'strong'] }, code('b')]);
  assert.equal(toMarkdown(blocks), '**`a`**`b`\n');
  assert.deepEqual(read(blocks), [{ type: 'strong', children: [code('a')] }, code('b')]);
});

test('many code runs side by side are written in linear time', () => {
  const runs = Array.from({ length: 20_000 }, () => code('a'));
  const out = underBudget(1000, () => toMarkdown(para(runs)));
  assert.equal(out, `\`${'a'.repeat(20_000)}\`\n`);
});

// The marks a run is under are a set, as the writer keeps a mark open across runs that both hold it:
// their order, or one held twice, parts nothing, so `a``b` was written for these too.
test('code runs under the same marks in another order read back as one span', () => {
  const blocks = para([
    { type: 'text', value: 'a', marks: ['strong', 'em', 'code'] },
    { type: 'text', value: 'b', marks: ['em', 'strong', 'code'] },
  ]);
  assert.doesNotMatch(toMarkdown(blocks), /a``b/);
  assert.equal(fromMarkdown(toMarkdown(blocks))[0].content.length, 1);
  assert.match(JSON.stringify(read(blocks)), /"value":"ab"/);
});

test('code runs under a mark held twice by one and once by the other read back as one span', () => {
  const blocks = para([
    { type: 'text', value: 'a', marks: ['strong', 'strong', 'code'] },
    { type: 'text', value: 'b', marks: ['strong', 'code'] },
  ]);
  assert.equal(toMarkdown(blocks), '**`ab`**\n');
  assert.deepEqual(read(blocks), [{ type: 'strong', children: [code('ab')] }]);
});

test('an empty text run between two code runs writes nothing, so it parts nothing', () => {
  const blocks = para([code('a'), { type: 'text', value: '' }, code('b')]);
  assert.equal(toMarkdown(blocks), '`ab`\n');
  assert.deepEqual(read(blocks), [code('ab')]);
});

test('an empty run under its own marks between two code runs writes nothing, so it parts nothing', () => {
  const blocks = para([code('a'), { type: 'text', value: '', marks: ['strong', 'code'] }, code('b')]);
  assert.equal(toMarkdown(blocks), '`ab`\n');
  assert.deepEqual(read(blocks), [code('ab')]);
});
