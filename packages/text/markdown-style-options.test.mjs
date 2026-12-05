import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

// Synthetic doc: headings, marks beside words and spaces, escapes, lists in a row, code holding both fences.
const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length && { marks: marks.map((type) => ({ type })) }) });
const doc = [
  { type: 'heading', level: 1, text: 'Field guide' },
  { type: 'heading', level: 2, text: '1. Start here' },
  { type: 'heading', level: 2, text: 'Rows | columns' },
  { type: 'heading', level: 3, text: 'Details' },
  { type: 'paragraph', content: [t('un'), t('believ', 'em'), t('able and x'), t('y', 'strong'), t('z, '), t('loud', 'strong'), t(' then '), t('both', 'strong', 'em'), t(' and a'), t('b', 'strong', 'em'), t('c.')] },
  { type: 'paragraph', text: 'snake_case, *stars*, _under_ and __double__ stay words.' },
  { type: 'list', items: ['one', 'two'] },
  { type: 'list', items: ['three'] },
  { type: 'list', ordered: true, items: Array.from({ length: 11 }, (_, i) => `step ${i}`) },
  { type: 'list', ordered: true, start: 4, items: ['four', 'five'] },
  { type: 'code', lang: 'md', code: '~~~\ninside\n```' },
  { type: 'callout', tone: 'warning', text: 'Mind the gap' },
];

const STYLES = { bullet: ['-', '*', '+'], emphasis: ['*', '_'], strong: ['**', '__'], heading: ['atx', 'setext'], fence: ['```', '~~~'], orderedNumbering: ['increment', 'one'] };
const combos = Object.entries(STYLES).reduce((all, [key, values]) => all.flatMap((o) => values.map((v) => ({ ...o, [key]: v }))), [{}]);

// Strong inside em or em inside strong is the same text: inline marks as runs of words, each with its set of marks.
const MARKS = new Set(['strong', 'em', 'strikethrough']);
const runs = (nodes, on = []) => nodes.flatMap((n) => (MARKS.has(n?.type) ? runs(n.children, [...on, n.type]) : [{ ...n, on: [...on].sort() }]));
const plain = (v) => (Array.isArray(v) ? v.map(plain) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, (k === 'content' || k === 'children') && Array.isArray(x) ? runs(x).map(plain) : plain(x)])) : v);

test('bullet * and emphasis _ write those markers', () => {
  const out = toMarkdown(doc, { bullet: '*', emphasis: '_', strong: '__' });
  assert.match(out, /^\* one\n\* two$/m);
  assert.match(out, /^- three$/m, 'a second list in a row still switches its marker');
  assert.match(out, / ___both___ /);
  assert.match(out, /__loud__/);
  // Beside a letter a _ run opens nothing, so there it is * and **.
  assert.match(out, /un\*believ\*able/);
  assert.match(out, /x\*\*y\*\*z/);
  assert.match(out, /a\*\*\*b\*\*\*c/);
  assert.match(out, /^> __Warning:__ Mind the gap$/m);
  assert.match(out, /snake_case, \\\*stars\\\*, \\_under\\_ and \\_\\_double\\_\\_/);
  assert.match(toMarkdown(doc, { bullet: '+' }), /^\+ one\n\+ two\n\n- three$/m);
});

test('setext underlines levels 1 and 2', () => {
  const out = toMarkdown(doc, { heading: 'setext' });
  assert.match(out, /^Field guide\n===========$/m);
  assert.match(out, /^1\\\. Start here\n-{14}$/m);
  assert.match(out, /^## Rows \| columns$/m, 'a | under a --- could make a table');
  assert.match(out, /^### Details$/m);
  assert.match(toMarkdown(doc, { heading: 'setext', headingOffset: 1 }), /^Field guide\n-----------$/m);
});

test('fence ~~~ is longer than any ~~~ in the code', () => {
  const out = toMarkdown(doc, { fence: '~~~' });
  assert.match(out, /^~~~~md\n~~~\ninside\n```\n~~~~$/m);
  assert.equal(toMarkdown([{ type: 'code', lang: 'js', code: 'x()' }], { fence: '~~~' }), '~~~js\nx()\n~~~\n');
});

test('orderedNumbering one numbers every item as the first', () => {
  const out = toMarkdown(doc, { orderedNumbering: 'one' });
  for (let i = 0; i < 11; i++) assert.match(out, new RegExp(`^1\\. step ${i}$`, 'm'));
  assert.match(out, /^4\) four\n4\) five$/m, 'a second list in a row still switches its marker');
});

test('the defaults write what they wrote before', () => {
  const before = toMarkdown(doc);
  assert.equal(toMarkdown(doc, combos[0]), before);
  assert.equal(
    before,
    [
      '# Field guide',
      '## 1. Start here',
      '## Rows | columns',
      '### Details',
      'un*believ*able and x**y**z, **loud** then ***both*** and a***b***c.',
      'snake_case, \\*stars\\*, \\_under\\_ and \\_\\_double\\_\\_ stay words.',
      '- one\n- two',
      '* three',
      `${Array.from({ length: 11 }, (_, i) => `${i + 1}. step ${i}`).join('\n')}`,
      '4) four\n5) five',
      '````md\n~~~\ninside\n```\n````',
      '> **Warning:** Mind the gap\n',
    ].join('\n\n'),
  );
});

test('every combination imports back to the same blocks', () => {
  assert.equal(combos.length, 96);
  const want = plain(fromMarkdown(toMarkdown(doc)));
  for (const style of combos) assert.deepEqual(plain(fromMarkdown(toMarkdown(doc, style))), want, JSON.stringify(style));
});

test('a bad value is a TypeError; round-trip mode takes only the defaults', () => {
  assert.throws(() => toMarkdown(doc, { bullet: '•' }), { name: 'TypeError', message: "toMarkdown: bullet must be '-' or '*' or '+'" });
  assert.throws(() => toMarkdown(doc, { fence: '``' }), TypeError);
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', emphasis: '_' }), /round-trip mode cannot take bullet/);
  assert.equal(toMarkdown(doc, { mode: 'round-trip', bullet: '-' }).markdown, toMarkdown(doc, { mode: 'round-trip' }).markdown);
});
