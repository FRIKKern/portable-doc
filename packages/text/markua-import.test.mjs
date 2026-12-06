// SPDX-License-Identifier: Apache-2.0
// fromMarkua: a Leanpub Markua manuscript reads as a doc, its additions as blocks and notices, doc text with
// { } < > stays text, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/markua.js';
import { fromMarkua } from './markua-import.js';

/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);
const words = (x) => strings(x).join('');

const BOOK = `{class: part}
# Part One

## Packing

Pack water.{i: "water"} See the note.[^1]

A> An aside.
B> A plain blurb.
W> Check the weather.
T> Leave at noon.
E> Never alone.
I> Two hours.
Q> Why go?
D> Talk it over.
X> Pack a bag.

{caption: "The trail", alt: "Map of the trail"}
![](resources/trail.png)

{caption: "Gear", id: gear}
| Item | Count |
|------|-------|
| tent | 1 |

{title: "list.js", format: javascript}
\`\`\`
const gear = ['tent'];
\`\`\`

{pagebreak}

{id: last, width: 60}
The end.

[^1]: Water first.
`;

test('a manuscript reads as a part heading, headings, blurbs as callouts, captioned figures, titled code, a divider, an id and a footnote', () => {
  const { doc, notices } = fromMarkua(BOOK);
  assert.equal(validate(doc).ok, true);
  const [part, chapter] = doc.blocks;
  assert.deepEqual([part.type, part.level, words(part.content)], ['heading', 1, 'Part One']);
  assert.deepEqual([chapter.type, chapter.level, words(chapter.content)], ['heading', 2, 'Packing']);
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'callout').map((b) => b.tone), ['info', 'neutral', 'warning', 'success', 'danger', 'info', 'info', 'info', 'info']);
  assert.ok(words(doc.blocks.find((b) => b.tone === 'warning')).includes('Check the weather.'));
  const figures = doc.blocks.filter((b) => b.type === 'figure');
  assert.deepEqual(figures[0], { type: 'figure', caption: 'The trail', child: { type: 'image', src: 'resources/trail.png', alt: 'Map of the trail' } });
  assert.deepEqual([figures[1].caption, figures[1].id, figures[1].child.type], ['Gear', 'gear', 'table']);
  const code = doc.blocks.find((b) => b.type === 'code');
  assert.deepEqual([code.filename, code.lang, code.value.trim()], ['list.js', 'javascript', "const gear = ['tent'];"]);
  assert.ok(doc.blocks.some((b) => b.type === 'divider'));
  const end = doc.blocks.find((b) => b.id === 'last');
  assert.deepEqual([end.type, words(end.content)], ['paragraph', 'The end.']);
  assert.equal(doc.blocks.at(-1).type, 'footnote');
  assert.ok(!words(doc).includes('water"'), 'the index entry is gone');
  assert.ok(!/markuaz/.test(JSON.stringify(doc)), 'no marker is left');
  const codes = notices.map((n) => n.code);
  assert.equal(codes.filter((c) => c === 'markua_part_heading').length, 1);
  assert.equal(codes.filter((c) => c === 'markua_index_dropped').length, 1);
  assert.deepEqual(notices.filter((n) => n.code === 'markua_blurb_kind').map((n) => n.kind), ['question', 'discussion', 'exercise']);
  assert.deepEqual(notices.filter((n) => n.code === 'markua_attribute_dropped').map((n) => n.key), ['width']);
});

test('text with { } < > stays text; an image is kept only from a relative path', () => {
  const { doc, notices } = fromMarkua('Use {x} and <b>y</b> > z, {{ a }} and {% b %}.\n\n<div>c</div>\n\n![far](https://example.com/a.png)\n\n![up](../secret.png)\n');
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks.map((b) => [b.type, words(b.content)]), [
    ['paragraph', 'Use {x} and <b>y</b> > z, {{ a }} and {% b %}.'],
    ['paragraph', '<div>c</div>'],
    ['paragraph', 'far'],
    ['paragraph', 'up'],
  ]);
  assert.equal(notices.find((n) => n.code === 'markua_image_not_relative')?.count, 2);
});

test('the format reads .markua, its sample imports, and anything reads without throwing', () => {
  assert.deepEqual([format.id, format.ends], ['markua', ['markua']]);
  const { doc } = format.read(format.sample);
  assert.equal(validate(doc).ok, true);
  assert.ok(doc.blocks.some((b) => b.type === 'figure'));
  for (const s of [undefined, '', '{', '{}', '{caption: "x"}', '{pagebreak}', 'A>', 'Q>', '![](', '```', '{i: x}', 'markuaz0']) {
    assert.equal(validate(fromMarkua(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});

test('hostile inputs end with the budget notice in under 1 s', () => {
  const hostile = [
    ['100,000 attribute lines with no block', '{caption: "x", alt: "y"}\n'.repeat(100_000), { budget: 4_000_000 }],
    ['60,000 nested A> lines', 'A> > > > > word\n'.repeat(60_000), { budget: 4_000_000 }],
    ['an unclosed {caption: of 1 MB', `{caption: "${'x'.repeat(1_000_000)}\n\n![](a.png)\n`, { budget: 2_500_000 }],
  ];
  for (const [what, input, limits] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromMarkua(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.ok(notices.some((n) => n.code === 'import_work_spent'), what);
  }
});
