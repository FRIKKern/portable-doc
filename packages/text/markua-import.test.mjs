// SPDX-License-Identifier: Apache-2.0
// fromMarkua: a Leanpub Markua manuscript reads as a doc (Markdown plus blurbs, attribute lines, part
// headings and page breaks), { } < > in its words stay words, images stay in the manuscript's folder, and
// hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/markua.js';
import { fromMarkua } from './markua-import.js';

const t = (value) => ({ type: 'text', value });
const callout = (tone, words) => ({ type: 'callout', tone, content: [t(words)] });
const codes = (notices) => notices.map((n) => n.code);

const BOOK = `{class: part}
# Part One

## Getting started

Words with an index entry{i: "entry"} and a note[^1].

A> An aside
A> on two lines.

B> A blurb.
W> A warning.
T> A tip.
E> An error.
I> Some information.
Q> A question?
D> A discussion.
X> An exercise.

{caption: "The route", alt: "A map"}
![old words](resources/map.png)

{caption: "Prices"}
| Item | Cost |
|------|------|
| tent | 90 |

{title: "hello.rb", format: ruby}
\`\`\`
puts "hi"
\`\`\`

{pagebreak}

{id: last, width: 50}
The end.

[^1]: The note.
`;

test('a manuscript reads as a part heading, headings, each blurb kind, a captioned image and table, titled code, a page break, an id and a footnote', () => {
  const { doc, notices } = fromMarkua(BOOK);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'heading', 'paragraph', ...Array(9).fill('callout'), 'figure', 'figure', 'code', 'divider', 'paragraph', 'footnote']);
  const [part, h2, words, ...rest] = doc.blocks;
  assert.deepEqual(part, { type: 'heading', level: 1, content: [t('Part One')] });
  assert.deepEqual(h2, { type: 'heading', level: 2, content: [t('Getting started')] });
  assert.deepEqual(words.content, [t('Words with an index entry and a note[1].')]);
  assert.deepEqual(rest.slice(0, 9), [
    callout('info', 'An aside on two lines.'),
    callout('neutral', 'A blurb.'),
    callout('warning', 'A warning.'),
    callout('success', 'A tip.'),
    callout('danger', 'An error.'),
    callout('info', 'Some information.'),
    callout('neutral', 'A question?'),
    callout('neutral', 'A discussion.'),
    callout('neutral', 'An exercise.'),
  ]);
  const [image, table, code, , last, notes] = rest.slice(9);
  assert.deepEqual(image, { type: 'figure', caption: 'The route', child: { type: 'image', src: 'resources/map.png', alt: 'A map' } });
  assert.equal(table.caption, 'Prices');
  assert.equal(table.child.type, 'table');
  assert.deepEqual(code, { type: 'code', value: 'puts "hi"', filename: 'hello.rb', lang: 'ruby' });
  assert.deepEqual(last, { type: 'paragraph', content: [t('The end.')], id: 'last' });
  assert.deepEqual(notes.notes, [{ text: 'The note.' }]);
  assert.deepEqual(codes(notices).sort(), ['markua_attribute_dropped', 'markua_blurb_no_tone', 'markua_index_dropped', 'markua_part_heading']);
  assert.deepEqual(notices.find((n) => n.code === 'markua_attribute_dropped'), { code: 'markua_attribute_dropped', path: '/blocks', line: 35, key: 'width', fix: 'Markua attributes other than caption, alt, title, format and id have no place in the doc' });
  assert.deepEqual(notices.find((n) => n.code === 'markua_blurb_no_tone').kinds, ['Q', 'D', 'X']);
});

test('{ } < > in doc text stay text: no HTML, no attributes, no tags', () => {
  const { doc } = fromMarkua('Use <b>bold</b> and {curly} > here, `a<b`.\n\nW> A <script>x</script> {i\n\n{not an attribute list}\n');
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [t('Use <b>bold</b> and {curly} > here, '), { type: 'code', value: 'a<b' }, t('.')] },
    callout('warning', 'A <script>x</script> {i'),
    { type: 'paragraph', content: [t('{not an attribute list}')] },
  ]);
});

test('an image is read only from the manuscript folder; a web address is kept as safeUrl takes it', () => {
  const { doc } = fromMarkua('![in](./img/a.png)\n\n![up](../secret.png)\n\n![root](/etc/x.png)\n\n![web](https://example.com/x.png)\n\n![bad](javascript:alert(1))\n');
  assert.deepEqual(doc.blocks.slice(0, 4), [
    { type: 'image', src: './img/a.png', alt: 'in' },
    { type: 'paragraph', content: [t('up')] },
    { type: 'paragraph', content: [t('root')] },
    { type: 'image', src: 'https://example.com/x.png', alt: 'web' },
  ]);
  assert.ok(!JSON.stringify(doc).includes('javascript:'));
});

test('words that look like the tag an attribute line leaves stay words', () => {
  const { doc } = fromMarkua('markuaattrx0 markuaattrxx1\n\n{id: a}\n# Head\n');
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('markuaattrx0 markuaattrxx1')] }, { type: 'heading', level: 1, content: [t('Head')], id: 'a' }]);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['100,000 attribute lines with no block after them', '{caption: "x", width: 3}\n'.repeat(100_000), 'width'],
    ['60,000 nested A> lines', Array.from({ length: 60_000 }, (_, i) => `${'A> '.repeat(1 + (i % 50))}word`).join('\n'), 'word'],
    ['an unclosed {caption: of 1 MB', `{caption: "${'x'.repeat(1_000_000)}\n![a](b.png)\n`, 'xxxx'],
  ];
  for (const [what, input, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromMarkua(input, { budget: 1_000_000 }));
    assert.ok(notices.some((n) => n.code === 'import_work_spent' && n.rule === 'budget'), what);
    assert.ok(JSON.stringify(doc).includes(word), what);
    assert.ok(!JSON.stringify(doc).includes('markuaattr'), what);
  }
});

test('the format file reads its sample to a valid doc', () => {
  const { doc } = format.read(format.sample);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'heading', 'paragraph', 'callout', 'figure']);
});
