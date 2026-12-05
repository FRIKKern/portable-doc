import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

// toMarkdown's style option: the markers a repo's Markdown linter asks for, each choice reading back as the same blocks.
const t = (value) => ({ type: 'text', value });
const em = (...children) => ({ type: 'em', children });
const strong = (...children) => ({ type: 'strong', children });

const DOC = [
  { type: 'heading', level: 1, text: 'Field guide' },
  {
    type: 'paragraph',
    content: [t('Read '), em(t('slowly')), t(', then '), strong(t('act')), t('. Un'), em(t('believ')), t('able, ('), em(t('aside')), t('), '), strong(t('very '), em(t('much')), t(' so')), t(' and snake_case * _ + ~.')],
  },
  { type: 'heading', level: 2, text: 'Steps | tools' },
  { type: 'heading', level: 2, text: 'Setup' },
  { type: 'list', ordered: false, items: [[t('one')], { content: [t('two')], children: [{ type: 'list', ordered: true, start: 3, items: [[t('three')], [t('four')]] }] }] },
  { type: 'list', ordered: false, items: [[t('after')]] },
  { type: 'list', ordered: true, items: [[t('first')], [t('second')], [t('third')]] },
  { type: 'heading', level: 3, text: 'Code' },
  { type: 'code', lang: 'md', value: '```\nfenced\n```\n~~~~\nmore\n~~~~' },
  { type: 'callout', tone: 'warning', content: [t('Mind the '), strong(t('frost')), t('.')] },
  { type: 'divider' },
  { type: 'paragraph', content: [t('End.')] },
];

const CHOICES = { bullet: ['-', '*', '+'], emphasis: ['*', '_'], strong: ['**', '__'], heading: ['atx', 'setext'], fence: ['```', '~~~'], orderedNumbering: ['increment', 'one'] };
const combos = Object.entries(CHOICES).reduce((all, [key, values]) => all.flatMap((s) => values.map((v) => ({ ...s, [key]: v }))), [{}]);

test('bullet * and emphasis _ write those markers', () => {
  const md = toMarkdown(DOC, { style: { bullet: '*', emphasis: '_' } });
  assert.match(md, /^\* one$/m);
  assert.match(md, /^\* two$/m);
  assert.match(md, /Read _slowly_, then \*\*act\*\*/);
  assert.match(md, /\(_aside_\)/);
  // Mid-word underscores open nothing, so that run keeps asterisks.
  assert.match(md, /Un\*believ\*able/);
  // A list right after another switches its marker, so the two stay two.
  assert.match(md, /^- after$/m);
  assert.match(toMarkdown(DOC, { style: { bullet: '+' } }), /^\+ one$/m);
});

test('strong __ writes underscores, and the callout label with them', () => {
  const md = toMarkdown(DOC, { style: { strong: '__' } });
  assert.match(md, /then __act__\./);
  assert.match(md, /__very \*much\* so__/);
  assert.match(md, /^> __Warning:__ Mind the __frost__\.$/m);
});

test('setext writes === under level 1 and --- under level 2, # above', () => {
  const md = toMarkdown(DOC, { style: { heading: 'setext' } });
  assert.ok(md.startsWith('Field guide\n===========\n\n'), md);
  assert.match(md, /^Setup\n-----$/m);
  assert.match(md, /^### Code$/m);
  // A | in the words could turn the underline into a table's: that heading stays #.
  assert.match(md, /^## Steps \| tools$/m);
  // headingOffset counts: a level 1 under an offset of 1 is ---, a level 2 is ###.
  assert.equal(toMarkdown(DOC.slice(0, 1), { headingOffset: 1, style: { heading: 'setext' } }), 'Field guide\n-----------\n');
});

test('fence ~~~ is used, and lengthened when the code holds ~~~', () => {
  const md = toMarkdown(DOC, { style: { fence: '~~~' } });
  assert.match(md, /^~~~~~md\n```\nfenced\n```\n~~~~\nmore\n~~~~\n~~~~~$/m);
  assert.equal(toMarkdown([{ type: 'code', lang: 'js', value: 'a()' }], { style: { fence: '~~~' } }), '~~~js\na()\n~~~\n');
  assert.equal(toMarkdown([{ type: 'code', lang: 'js', value: '' }], { style: { fence: '~~~' } }), '~~~js\n~~~\n');
});

test('orderedNumbering one writes the first number for every item', () => {
  const md = toMarkdown(DOC, { style: { orderedNumbering: 'one' } });
  assert.match(md, /^1\. first\n1\. second\n1\. third$/m);
  assert.match(md, /^ {2}3\. three\n {2}3\. four$/m);
});

test('the defaults are byte for byte the output with no style', () => {
  const plain = toMarkdown(DOC);
  assert.equal(toMarkdown(DOC, { style: {} }), plain);
  assert.equal(toMarkdown(DOC, { style: { bullet: '-', emphasis: '*', strong: '**', heading: 'atx', fence: '```', orderedNumbering: 'increment' } }), plain);
  assert.ok(plain.startsWith('# Field guide\n\n'), plain);
  assert.match(plain, /^- one$/m);
  assert.match(plain, /Read \*slowly\*, then \*\*act\*\*/);
  assert.match(plain, /^````md$/m);
  assert.match(plain, /^1\. first\n2\. second\n3\. third$/m);
  assert.deepEqual(toMarkdown(DOC, { mode: 'round-trip', style: {} }), toMarkdown(DOC, { mode: 'round-trip' }));
});

test('an unknown key or value is a TypeError', () => {
  assert.throws(() => toMarkdown(DOC, { style: { bullet: '#' } }), { name: 'TypeError', message: /style\.bullet must be '-' or '\*' or '\+'/ });
  assert.throws(() => toMarkdown(DOC, { style: { italic: '_' } }), { name: 'TypeError', message: /style must be an object of bullet/ });
  assert.throws(() => toMarkdown(DOC, { style: 'lint' }), TypeError);
  assert.throws(() => toMarkdown(DOC, { style: { fence: '~~' }, mode: 'round-trip' }), TypeError);
});

test(`every one of the ${combos.length} style combinations imports back as the same blocks`, () => {
  assert.equal(combos.length, 96);
  const want = fromMarkdown(toMarkdown(DOC));
  const trip = toMarkdown(DOC, { mode: 'round-trip' });
  const tripBack = fromMarkdown(trip.markdown);
  for (const style of combos) {
    const label = JSON.stringify(style);
    assert.deepEqual(fromMarkdown(toMarkdown(DOC, { style })), want, label);
    const { markdown, lost } = toMarkdown(DOC, { mode: 'round-trip', style });
    assert.deepEqual(lost, trip.lost, label);
    assert.deepEqual(fromMarkdown(markdown), tripBack, label);
    // Every block was written in the style's own Markdown, none kept as a portabledoc fence instead.
    assert.equal(markdown.includes('portabledoc'), trip.markdown.includes('portabledoc'), label);
  }
});
