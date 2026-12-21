import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

// Synthetic: each marker the style picks, a mark inside a word, two lists in a row, and code holding both fences.
const t = (value, mark) => (mark ? { type: 'text', value, marks: [{ type: mark }] } : { type: 'text', value });
const doc = [
  { type: 'heading', level: 1, text: 'Field guide' },
  { type: 'paragraph', content: [t('Read '), t('this', 'em'), t(' and '), t('that', 'strong'), t(', un'), t('believ', 'em'), t('able, snake_case and 2*3.')] },
  { type: 'heading', level: 2, text: '- Setup #' },
  { type: 'list', items: ['one', 'two'] },
  { type: 'list', items: ['three'] },
  { type: 'list', ordered: true, items: ['a', 'b', 'c'] },
  { type: 'list', ordered: true, start: 7, items: ['g', 'h'] },
  { type: 'heading', level: 3, text: 'Deep' },
  { type: 'code', lang: 'md', code: 'x\n~~~\ny\n```' },
  { type: 'code', lang: 'js', code: 'let a = 1;' },
  { type: 'callout', tone: 'warning', text: 'Mind the gap' },
  { type: 'blockquote', content: [t('Quoted '), t('words', 'em')] },
];

// Today's output, pinned: the defaults must keep it byte for byte.
const BEFORE = String.raw`# Field guide

Read *this* and **that**, un*believ*able, snake_case and 2\*3.

## - Setup \#

- one
- two

* three

1. a
2. b
3. c

7) g
8) h

### Deep

` + '````md\nx\n~~~\ny\n```\n````\n\n```js\nlet a = 1;\n```\n\n> **Warning:** Mind the gap\n\n> Quoted *words*\n';

const STYLES = { bullet: ['-', '*', '+'], emphasis: ['*', '_'], strong: ['**', '__'], heading: ['atx', 'setext'], fence: ['```', '~~~'], orderedNumbering: ['increment', 'one'] };
const combos = Object.entries(STYLES).reduce((all, [k, vs]) => all.flatMap((s) => vs.map((v) => ({ ...s, [k]: v }))), [{}]);

test('bullet * and emphasis _ write those markers; a mark inside a word keeps *', () => {
  const md = toMarkdown(doc, { style: { bullet: '*', emphasis: '_', strong: '__' } });
  assert.match(md, /^\* one\n\* two$/m);
  assert.match(md, /^- three$/m, 'a list right after another switches its marker, so the two do not merge');
  assert.match(md, /Read _this_ and __that__, un\*believ\*able, snake_case/);
  assert.match(md, /^> __Warning:__ Mind the gap$/m, 'labels take the strong marker too');
  assert.match(toMarkdown(doc, { style: { bullet: '+' } }), /^\+ one\n\+ two\n\n- three$/m);
});

test('an empty first nested item stays separate from its parent under every bullet style', () => {
  const child = { type: 'list', ordered: false, items: [[t('Second')]] };
  const list = { type: 'list', ordered: false, items: [{ content: [t('Parent')], children: [child] }] };
  const blocks = [{ ...list, items: [{ ...list.items[0], children: [{ ...child, items: [[], ...child.items] }] }] }];
  for (const bullet of STYLES.bullet) {
    const markdown = toMarkdown(blocks, { style: { bullet } });
    assert.equal(markdown, `${bullet} Parent\n\n  ${bullet}\n  ${bullet} Second\n`);
    assert.deepEqual(fromMarkdown(markdown), [list]);
  }
});

test('setext writes === under level 1 and --- under level 2, # from level 3', () => {
  const md = toMarkdown(doc, { style: { heading: 'setext' } });
  assert.match(md, /^Field guide\n={11}$/m);
  assert.match(md, /^\\- Setup #\n-{10}$/m, 'the line is escaped as a line start');
  assert.match(md, /^### Deep$/m);
  assert.match(toMarkdown(doc, { style: { heading: 'setext' }, headingOffset: 1 }), /^Field guide\n-{11}$/m);
});

test('fence ~~~ is used, and lengthened when the code holds ~~~', () => {
  const md = toMarkdown(doc, { style: { fence: '~~~' } });
  assert.ok(md.includes('~~~~md\nx\n~~~\ny\n```\n~~~~\n'), md);
  assert.ok(md.includes('~~~js\nlet a = 1;\n~~~\n'), md);
  assert.doesNotMatch(md, /^```(md|js)$/m);
});

test('orderedNumbering one writes the first number for every item', () => {
  const md = toMarkdown(doc, { style: { orderedNumbering: 'one' } });
  assert.match(md, /^1\. a\n1\. b\n1\. c$/m);
  assert.match(md, /^7\) g\n7\) h$/m);
});

test('defaults are byte-identical to before', () => {
  assert.equal(toMarkdown(doc), BEFORE);
  assert.equal(toMarkdown(doc, { style: {} }), BEFORE);
  assert.equal(toMarkdown(doc, { style: Object.fromEntries(Object.entries(STYLES).map(([k, v]) => [k, v[0]])) }), BEFORE);
});

test('every option combination imports back to the same blocks', () => {
  assert.equal(combos.length, 96);
  const want = fromMarkdown(toMarkdown(doc));
  const wantRound = fromMarkdown(toMarkdown(doc, { mode: 'round-trip' }).markdown);
  for (const style of combos) {
    assert.deepEqual(fromMarkdown(toMarkdown(doc, { style })), want, JSON.stringify(style));
    assert.deepEqual(fromMarkdown(toMarkdown(doc, { mode: 'round-trip', style }).markdown), wantRound, `round-trip ${JSON.stringify(style)}`);
  }
});

test('an unknown style key or marker is a TypeError', () => {
  assert.throws(() => toMarkdown(doc, { style: 'tight' }), { name: 'TypeError', message: 'toMarkdown: style must be an object' });
  assert.throws(() => toMarkdown(doc, { style: { bullet: '•' } }), { name: 'TypeError', message: /style\.bullet must be one of '-', '\*', '\+'/ });
  assert.throws(() => toMarkdown(doc, { style: { indent: 4 } }), { name: 'TypeError', message: /style takes bullet, .* not indent/ });
});
