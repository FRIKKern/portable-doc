// SPDX-License-Identifier: Apache-2.0
// fromMarkua reads a Leanpub Markua manuscript (markua-import.js): Markdown plus blurbs as callouts, attribute
// lines put on the next block, {pagebreak} as a divider, part headings kept, index entries dropped; { } < > kept
// as text; only relative image paths; and hostile manuscripts cut by the one work meter in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { MARKUA_ATTRIBUTE_DROPPED, MARKUA_IMAGE_DROPPED, MARKUA_INDEX_DROPPED, MARKUA_NO_TONE, MARKUA_PART, fromMarkua } from './markua-import.js';
import { format } from './formats/markua.js';

const words = (nodes) => (Array.isArray(nodes) ? nodes.map((n) => n.value ?? words(n.children ?? [])).join('') : '');
const codes = (notices) => notices.map((n) => n.code);

const BOOK = `{class: part}
# Getting started

{id: packing}
## Packing

Pack water.[^1] See the list{i: "list"}.

A> An aside.
B> A blurb.
W> Mind the weather.
T> Leave early.
E> No fires.
I> Maps help.
Q> Who carries the stove?
D> Discuss the routes.
X> Draw a map.

{caption: "The route", alt: "A map", width: 60}
![](resources/route.png)

{caption: "Gear"}
| Item | Count |
| ---- | ----- |
| Tent | 1 |

{title: "pack.rb", format: ruby}
\`\`\`
puts "ready"
\`\`\`

{pagebreak}

Done.

[^1]: A litre each.
`;

test('a manuscript reads to its blocks: part and headings, each blurb kind, captioned image, table and titled code, a page break, an id and a footnote', () => {
  const { doc, notices } = fromMarkua(BOOK);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  const [part, packing, para, ...rest] = doc.blocks;
  assert.deepEqual([part.type, part.level, words(part.content)], ['heading', 1, 'Getting started']);
  assert.deepEqual([packing.type, packing.level, packing.id, words(packing.content)], ['heading', 2, 'packing', 'Packing']);
  assert.match(words(para.content), /^Pack water\.\[1\] See the list\.$/);
  const callouts = rest.slice(0, 9);
  assert.deepEqual(callouts.map((b) => [b.type, b.tone, b.title]), [
    ['callout', 'info', undefined],
    ['callout', 'neutral', undefined],
    ['callout', 'warning', undefined],
    ['callout', 'success', undefined],
    ['callout', 'danger', undefined],
    ['callout', 'info', undefined],
    ['callout', 'neutral', 'Question'],
    ['callout', 'neutral', 'Discussion'],
    ['callout', 'neutral', 'Exercise'],
  ]);
  assert.deepEqual(callouts.map((b) => words(b.content).trim()), ['An aside.', 'A blurb.', 'Mind the weather.', 'Leave early.', 'No fires.', 'Maps help.', 'Who carries the stove?', 'Discuss the routes.', 'Draw a map.']);
  const [image, table, code, divider, done, notes] = rest.slice(9);
  assert.deepEqual(image, { type: 'figure', caption: 'The route', child: { type: 'image', src: 'resources/route.png', alt: 'A map' } });
  assert.deepEqual([table.type, table.caption, table.child.type, table.child.rows.map((r) => r.map(words))], ['figure', 'Gear', 'table', [['Tent', '1']]]);
  assert.deepEqual(code, { type: 'code', value: 'puts "ready"', filename: 'pack.rb', lang: 'ruby' });
  assert.equal(divider.type, 'divider');
  assert.equal(words(done.content), 'Done.');
  assert.equal(notes.type, 'footnote');
  assert.match(JSON.stringify(notes.notes), /A litre each\./);
  assert.deepEqual(codes(notices).sort(), [MARKUA_ATTRIBUTE_DROPPED, MARKUA_INDEX_DROPPED, MARKUA_NO_TONE, MARKUA_NO_TONE, MARKUA_NO_TONE, MARKUA_PART].sort());
  assert.equal(notices.find((n) => n.code === MARKUA_ATTRIBUTE_DROPPED).key, 'width');
  assert.equal(notices.find((n) => n.code === MARKUA_PART).path, '/blocks/0');
});

test('{ } < > in doc text stay text, an escaped attribute line is a paragraph, and only a relative image path is kept', () => {
  const text = 'Use {braces} and 5 < 6 > 4 here.\n\n\\{caption: "no"\\}\n\nA> Keep {x} and 1 < 2 > 0.\n\n{caption: "a <b> {c}"}\n![](./a.png)\n\n![Far](https://example.com/x.png)\n\n![](../outside.png)\n';
  const { doc, notices } = fromMarkua(text);
  assert.ok(validate(doc).ok);
  const [use, escaped, callout, figure, far, ...more] = doc.blocks;
  assert.equal(words(use.content), 'Use {braces} and 5 < 6 > 4 here.');
  assert.equal(words(escaped.content), '{caption: "no"}');
  assert.equal(words(callout.content).trim(), 'Keep {x} and 1 < 2 > 0.');
  assert.deepEqual(figure, { type: 'figure', caption: 'a <b> {c}', child: { type: 'image', src: './a.png' } });
  assert.equal(words(far.content), 'Far');
  assert.deepEqual(more, []);
  assert.deepEqual(codes(notices), [MARKUA_IMAGE_DROPPED, MARKUA_IMAGE_DROPPED]);
});

test('a .markua file is a Markua manuscript; a .md file stays Markdown', () => {
  assert.equal(formatOf('book.markua', format.sample)?.id, 'markua');
  assert.notEqual(formatOf('book.md', format.sample)?.id, 'markua');
  const read = format.read(format.sample, { name: 'book.markua' });
  assert.ok(validate(read.doc).ok);
  assert.deepEqual(codes(read.notices), [MARKUA_PART]);
  assert.deepEqual(read.doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'callout', 'figure', 'code', 'footnote']);
});

test('100,000 attribute lines with no block, 60,000 nested A> lines and an unclosed {caption: of 1 MB end with the budget notice, each under 1 s', () => {
  const CASES = {
    attributes: '{caption: "x"}\n'.repeat(100_000),
    blurbs: `${'A> '.repeat(40)}deep\n`.repeat(60_000),
    caption: `{caption: "${'x '.repeat(500_000)}\n`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromMarkua(text, { budget: 1_000_000 }));
    assert.ok(validate(doc).ok, name);
    assert.ok(notices.some((n) => n.code === 'import_work_spent' && n.rule === 'budget'), name);
    assert.ok(!JSON.stringify(doc).includes('MkattrqZ'), `${name}: no placeholder is left in the doc`);
  }
  // Under the import's own budget the unclosed caption reads whole, as text.
  const { doc } = underBudget(1000, () => fromMarkua(CASES.caption));
  assert.ok(validate(doc).ok);
  assert.ok(words(doc.blocks[0].content).startsWith('{caption: "x x'));
});
