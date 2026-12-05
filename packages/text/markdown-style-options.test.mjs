import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

// Synthetic prose with every marker a style picks: headings, emphasis and strong (within a word
// too, side by side, and over one another), lists one after another, numbered lists and code.
const t = (value, ...marks) => (marks.length ? { type: 'text', value, marks: marks.map((type) => ({ type })) } : { type: 'text', value });
const doc = [
  { type: 'heading', level: 1, text: 'Field guide' },
  { type: 'paragraph', content: [t('Some '), t('quiet', 'em'), t(' and '), t('loud', 'strong'), t(' words, un'), t('believ', 'em'), t('able and over'), t('done', 'strong'), t('ness.')] },
  { type: 'paragraph', content: [t('Both', 'strong', 'em'), t(' then '), t('side', 'em'), t('by', 'strong'), t(' side, a snake_case name and a * star.')] },
  { type: 'heading', level: 2, text: 'Steps' },
  { type: 'list', items: ['pack the tent', 'fill the bottles'] },
  { type: 'list', items: ['a second list', 'right after the first'] },
  { type: 'list', ordered: true, items: ['first', 'second', 'third'] },
  { type: 'list', ordered: true, start: 4, items: ['fourth', 'fifth'] },
  { type: 'heading', level: 3, text: 'Code' },
  { type: 'code', lang: 'sh', value: 'echo "~~~ and ``` inside"\nls' },
  { type: 'code', value: 'plain' },
];

const CHOICES = { bullet: ['-', '*', '+'], emphasis: ['*', '_'], strong: ['**', '__'], heading: ['atx', 'setext'], fence: ['```', '~~~'], orderedNumbering: ['increment', 'one'] };
const combos = Object.entries(CHOICES).reduce((all, [k, vs]) => all.flatMap((c) => vs.map((v) => ({ ...c, [k]: v }))), [{}]);

test('bullet * and emphasis _ write those markers', () => {
  const md = toMarkdown(doc, { style: { bullet: '*', emphasis: '_' } });
  assert.match(md, /^\* pack the tent$/m);
  assert.match(md, /^\* fill the bottles$/m);
  assert.match(md, /Some _quiet_ and \*\*loud\*\*/);
  // Inside a word an _ cannot open emphasis, so that pair is written with *.
  assert.match(md, /un\*believ\*able/);
  // A list right after another switches its marker, so the two do not merge.
  assert.match(md, /^- a second list$/m);
});

test('strong __ writes it, and falls back to ** inside a word', () => {
  const md = toMarkdown(doc, { style: { strong: '__' } });
  assert.match(md, / and __loud__ words/);
  assert.match(md, /over\*\*done\*\*ness/);
});

test('setext writes === under level 1 and --- under level 2; level 3 stays #', () => {
  const md = toMarkdown(doc, { style: { heading: 'setext' } });
  assert.match(md, /^Field guide\n={11}$/m);
  assert.match(md, /^Steps\n-{5}$/m);
  assert.match(md, /^### Code$/m);
  assert.doesNotMatch(md, /^#{1,2} /m);
});

test('fence ~~~ is used, and lengthened when the code holds ~~~', () => {
  const md = toMarkdown(doc, { style: { fence: '~~~' } });
  assert.match(md, /^~~~~sh\necho "~~~ and ``` inside"\nls\n~~~~$/m);
  assert.match(md, /^~~~\nplain\n~~~$/m);
  assert.doesNotMatch(md, /^```/m);
});

test('orderedNumbering one writes the first number on every item', () => {
  const md = toMarkdown(doc, { style: { orderedNumbering: 'one' } });
  assert.match(md, /^1\. first\n1\. second\n1\. third$/m);
  assert.match(md, /^4\) fourth\n4\) fifth$/m);
});

test('defaults are byte-identical to no style', () => {
  const before = toMarkdown(doc);
  assert.equal(toMarkdown(doc, { style: {} }), before);
  assert.equal(toMarkdown(doc, { style: { bullet: '-', emphasis: '*', strong: '**', heading: 'atx', fence: '```', orderedNumbering: 'increment' } }), before);
  assert.match(before, /^# Field guide$/m);
  assert.match(before, /^- pack the tent$/m);
  assert.match(before, /^\* a second list$/m);
  assert.match(before, /^1\. first\n2\. second\n3\. third$/m);
  assert.match(before, /^````sh$/m);
  assert.match(before, /Some \*quiet\* and \*\*loud\*\*/);
});

test(`every style combination (${combos.length}) imports back as the same blocks`, () => {
  const want = fromMarkdown(toMarkdown(doc));
  assert.equal(want.length, doc.length);
  for (const style of combos) assert.deepEqual(fromMarkdown(toMarkdown(doc, { style })), want, JSON.stringify(style));
});

test('an unknown key or value is a TypeError, and round-trip mode refuses a style', () => {
  assert.throws(() => toMarkdown(doc, { style: { bullets: '*' } }), TypeError);
  assert.throws(() => toMarkdown(doc, { style: { fence: '"""' } }), TypeError);
  assert.throws(() => toMarkdown(doc, { style: '*' }), TypeError);
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', style: { bullet: '*' } }), TypeError);
});
