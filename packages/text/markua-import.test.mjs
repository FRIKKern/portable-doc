// SPDX-License-Identifier: Apache-2.0
// fromMarkua reads a Leanpub Markua manuscript (markua-import.js): a part heading, blurbs as callouts, attribute
// lines applied to the block after them, a page break, footnotes, index entries dropped; < { } stay text; images
// keep relative paths only; and hostile manuscripts cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/markua.js';
import { MARKUA_ATTRIBUTE_DROPPED, MARKUA_BLURB_TONE, MARKUA_IMAGE_DROPPED, MARKUA_INDEX_DROPPED, MARKUA_PART, fromMarkua } from './markua-import.js';

// A block's words, its inline nodes' values and children joined.
const words = (nodes) => (Array.isArray(nodes) ? nodes.map((n) => (typeof n.value === 'string' ? n.value : words(n.children ?? n.content))).join('') : '');
const codes = (notices) => notices.map((n) => n.code);

const BOOK = `{class: part}
# Part One

## Beds{i: "beds"}

Raised beds drain well.[^1]

A> An aside
A> on two lines.

B> A blurb.
W> Mind the frost.

T> Water early.

E> Never in noon sun.

I> Beds hold heat.

Q> Why raise them?

D> Talk it over.

X> Build one.

{caption: "The north bed", alt: "A raised bed", width: 50}
![](resources/bed.png)

{caption: "Bed sizes"}
| Bed | Rows |
|-----|------|
| North | 4 |

{caption: "Bed count", title: "beds.rb", format: ruby}
\`\`\`
beds = 4
\`\`\`

{pagebreak}

{id: last}
Last words.

[^1]: Most of them.
`;

test('a manuscript reads as a valid doc: a part heading, headings, every blurb kind, captioned image, table and titled code, a page break, an id, a footnote, an index entry dropped', () => {
  const { doc, notices } = fromMarkua(BOOK);
  assert.deepEqual(validate(doc), { ok: true });
  const b = doc.blocks;
  assert.deepEqual(b.map((x) => x.type), ['heading', 'heading', 'paragraph', ...Array(9).fill('callout'), 'figure', 'figure', 'figure', 'divider', 'paragraph', 'footnote']);
  assert.deepEqual([b[0].level, words(b[0].content)], [1, 'Part One']);
  assert.deepEqual([b[1].level, words(b[1].content).trim()], [2, 'Beds']);
  assert.deepEqual(b.slice(3, 12).map((c) => [c.tone, c.title ?? null]), [
    ['neutral', null], ['neutral', null], ['warning', null], ['success', null], ['danger', null], ['info', null],
    ['info', 'Question'], ['info', 'Discussion'], ['info', 'Exercise'],
  ]);
  assert.equal(words(b[3].content).replace(/\s+/g, ' '), 'An aside on two lines.');
  assert.deepEqual([b[12].caption, b[12].child.type, b[12].child.src, b[12].child.alt], ['The north bed', 'image', 'resources/bed.png', 'A raised bed']);
  assert.deepEqual([b[13].caption, b[13].child.type], ['Bed sizes', 'table']);
  assert.deepEqual([b[14].caption, b[14].child.type, b[14].child.value, b[14].child.lang, b[14].child.filename], ['Bed count', 'code', 'beds = 4', 'ruby', 'beds.rb']);
  assert.deepEqual([b[16].id, words(b[16].content)], ['last', 'Last words.']);
  assert.ok(!JSON.stringify(doc).includes('{i:'), 'the index entry is gone');
  assert.deepEqual(codes(notices).sort(), [MARKUA_ATTRIBUTE_DROPPED, MARKUA_BLURB_TONE, MARKUA_BLURB_TONE, MARKUA_BLURB_TONE, MARKUA_INDEX_DROPPED, MARKUA_PART].sort());
  assert.deepEqual(notices.find((n) => n.code === MARKUA_ATTRIBUTE_DROPPED).key, 'width');
  assert.equal(notices.find((n) => n.code === MARKUA_PART).line, 1);
});

test('a blurb of more than one paragraph keeps the rest in its body, an attribute line in it applied there too', () => {
  const { doc } = fromMarkua('{id: tip}\nT> First.\nT>\nT> Second.\nT>\nT> {caption: "A bed"}\nT> ![](resources/bed.png)\n');
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(doc.blocks, [{
    type: 'callout', tone: 'success', id: 'tip', content: [{ type: 'text', value: 'First.' }],
    slots: { body: [{ type: 'paragraph', content: [{ type: 'text', value: 'Second.' }] }, { type: 'figure', caption: 'A bed', child: { type: 'image', src: 'resources/bed.png' } }] },
  }]);
});

test('{ } < > in doc text stay text, in prose, a blurb and a caption', () => {
  const { doc } = fromMarkua('Use {braces} and <b>tags</b> > here.\n\nW> Keep <em> as {is}.\n\n{caption: "a <b> & c>"}\n```\nx\n```\n');
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(words(doc.blocks[0].content), 'Use {braces} and <b>tags</b> > here.');
  assert.equal(words(doc.blocks[1].content), 'Keep <em> as {is}.');
  assert.equal(doc.blocks[2].caption, 'a <b> & c>');
});

test('only a relative image is kept: a web, root, parent or javascript: address leaves its alt text with a notice', () => {
  const { doc, notices } = fromMarkua('![Bed](./img/bed.png)\n\n![Web](https://example.com/x.png)\n\n![Up](../secret.png)\n\n![](/etc/x.png)\n');
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(doc.blocks, [{ type: 'image', src: './img/bed.png', alt: 'Bed' }, { type: 'paragraph', content: [{ type: 'text', value: 'Web' }] }, { type: 'paragraph', content: [{ type: 'text', value: 'Up' }] }]);
  assert.deepEqual(codes(notices), [MARKUA_IMAGE_DROPPED, MARKUA_IMAGE_DROPPED, MARKUA_IMAGE_DROPPED]);
});

test('100,000 attribute lines with no block, 60,000 nested A> lines and an unclosed 1 MB {caption: end under 1 s, with the budget notice under a small budget', () => {
  const CASES = {
    attributes: '{caption: "x", alt: "y"}\n'.repeat(100_000),
    nested: `A> ${'> '.repeat(40)}deep\n`.repeat(60_000),
    unclosed: `{caption: "${'x'.repeat(1_000_000)}`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const whole = underBudget(1000, () => fromMarkua(text));
    assert.deepEqual(validate(whole.doc), { ok: true }, name);
    const { doc, notices } = underBudget(1000, () => fromMarkua(text, { budget: 200_000 }));
    assert.deepEqual(validate(doc), { ok: true }, name);
    assert.ok(notices.some((n) => n.code === 'import_work_spent' && n.rule === 'budget'), name);
  }
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'garden.markua' });
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'heading', 'paragraph', 'callout', 'figure', 'code', 'footnote']);
  assert.deepEqual([doc.blocks[5].filename, doc.blocks[5].lang], ['beds.rb', 'ruby']);
  assert.deepEqual(codes(notices).sort(), [MARKUA_INDEX_DROPPED, MARKUA_PART].sort());
  assert.deepEqual(format.ends, ['markua']);
  assert.equal(format.root(format.sample, 'markua'), true);
});
