import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

// Synthetic doc: each place a style option changes the Markdown, and text holding * and _.
const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const doc = [
  { type: 'heading', level: 1, content: [t('Field guide')] },
  { type: 'paragraph', content: [t('Some '), t('soft', [{ type: 'em' }]), t(' and '), t('loud', [{ type: 'strong' }]), t(' words, un'), t('frigging', [{ type: 'em' }]), t('believable.')] },
  { type: 'heading', level: 2, content: [t('Signs')] },
  { type: 'paragraph', content: [t('both', [{ type: 'strong' }, { type: 'em' }]), t(', '), t('a link', [{ type: 'em' }, { type: 'link', href: 'https://example.com/a' }]), t(' and 2 * 3 = _six_ in snake_case')] },
  { type: 'heading', level: 3, content: [t('Kinds')] },
  { type: 'list', items: ['ducks', 'geese'] },
  { type: 'list', ordered: true, items: ['first', 'second', 'third'] },
  { type: 'list', ordered: true, start: 3, items: ['third', 'fourth'] },
  { type: 'code', lang: 'md', code: '~~~\ninside\n~~~~~' },
  { type: 'code', lang: 'js', code: 'const a = `b`;\n```' },
];

const CHOICES = {
  bullet: ['-', '*', '+'],
  emphasis: ['*', '_'],
  strong: ['**', '__'],
  heading: ['atx', 'setext'],
  fence: ['```', '~~~'],
  orderedNumbering: ['increment', 'one'],
};
const combos = Object.entries(CHOICES).reduce((all, [key, values]) => all.flatMap((s) => values.map((v) => ({ ...s, [key]: v }))), [{}]);
const lines = (md) => md.split('\n');

test('defaults are byte for byte the Markdown written with no style', () => {
  const before = [
    '# Field guide',
    '',
    'Some *soft* and **loud** words, un*frigging*believable.',
    '',
    '## Signs',
    '',
    '***both***, *[a link](https://example.com/a)* and 2 \\* 3 = \\_six\\_ in snake_case',
    '',
    '### Kinds',
    '',
    '- ducks',
    '- geese',
    '',
    '1. first',
    '2. second',
    '3. third',
    '',
    '3) third',
    '4) fourth',
  ];
  const plain = toMarkdown(doc);
  assert.deepEqual(lines(plain).slice(0, before.length), before);
  assert.equal(toMarkdown(doc, { style: {} }), plain);
  assert.equal(toMarkdown(doc, { style: Object.fromEntries(Object.entries(CHOICES).map(([k, [first]]) => [k, first])) }), plain);
});

test('bullet * and emphasis _ write those markers', () => {
  const md = toMarkdown(doc, { style: { bullet: '*', emphasis: '_' } });
  assert.ok(lines(md).includes('* ducks') && lines(md).includes('* geese'));
  assert.ok(md.includes('Some _soft_ and **loud**'));
  // _ in a word's middle is no emphasis: that pair stays *.
  assert.ok(md.includes('un*frigging*believable'));
  assert.ok(toMarkdown(doc, { style: { bullet: '+' } }).includes('+ ducks\n+ geese'));
  assert.ok(toMarkdown(doc, { style: { strong: '__' } }).includes('and __loud__ words'));
});

test('setext writes === under level 1 and --- under level 2, level 3 stays #', () => {
  const md = toMarkdown(doc, { style: { heading: 'setext' } });
  assert.ok(md.startsWith('Field guide\n===\n'));
  assert.ok(md.includes('\nSigns\n---\n'));
  assert.ok(md.includes('\n### Kinds\n'));
});

test('fence ~~~ is used, and longer than any ~ run in the code', () => {
  const md = toMarkdown(doc, { style: { fence: '~~~' } });
  assert.ok(md.includes('~~~~~~md\n~~~\ninside\n~~~~~\n~~~~~~\n'));
  assert.ok(md.includes('~~~js\nconst a = `b`;\n```\n~~~\n'));
});

test('orderedNumbering one writes the start number for every item', () => {
  const md = lines(toMarkdown(doc, { style: { orderedNumbering: 'one' } }));
  assert.deepEqual(md.filter((l) => /^\d+[.)] /.test(l)), ['1. first', '1. second', '1. third', '3) third', '3) fourth']);
});

test(`every one of the ${combos.length} combinations imports back to the same blocks`, () => {
  assert.equal(combos.length, 96);
  const want = fromMarkdown(toMarkdown(doc));
  for (const style of combos) assert.deepEqual(fromMarkdown(toMarkdown(doc, { style })), want, JSON.stringify(style));
  // Round-trip mode takes the style too, and loses no block the default keeps.
  const lost = toMarkdown(doc, { mode: 'round-trip' }).lost;
  for (const style of combos) assert.deepEqual(toMarkdown(doc, { mode: 'round-trip', style }).lost, lost, JSON.stringify(style));
});

test('another key or value is a TypeError', () => {
  assert.throws(() => toMarkdown(doc, { style: 'tight' }), TypeError);
  assert.throws(() => toMarkdown(doc, { style: { bullet: 'x' } }), /style.bullet must be '-', '\*' or '\+'/);
  assert.throws(() => toMarkdown(doc, { style: { colour: 'red' } }), /not colour/);
});
