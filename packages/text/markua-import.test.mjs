// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { MARKUA_ATTRIBUTE_DROPPED, MARKUA_BLURB_TONE, MARKUA_IMAGE_DROPPED, MARKUA_INDEX_DROPPED, MARKUA_PART, fromMarkua } from './markua-import.js';

const BOOK = `{class: part}
# The trail

{id: packing}
## Packing

Pack water.[^1] Read the map{i: "map"} first.

A> An aside.
B> A blurb.
W> Check the weather.
T> Start early.
E> Never go alone.
I> The hut is open.
Q> Why so early?
D> Talk it over.
X> Pack a bag.

{caption: "The map", alt: "Trail map"}
![](resources/map.png)

{caption: "Gear", id: gear}
| Item | Weight |
|------|--------|
| tent | 2 kg |

{title: "plan.rb", format: ruby}
\`\`\`
puts "go"
\`\`\`

{pagebreak}

The end.

[^1]: Two litres.
`;

const text = (block) => (block.content ?? []).map((n) => n.value ?? '').join('');

test('a Markua manuscript imports its part heading, blurbs, captioned figures, titled code, page break, id and footnote', () => {
  const { doc, notices } = importText('book.markua', BOOK);
  assert.deepEqual(validate(doc), { ok: true });
  const [part, packing, para, ...rest] = doc.blocks;
  assert.deepEqual([part.type, part.level, text(part)], ['heading', 1, 'The trail']);
  assert.equal(packing.type, 'heading');
  assert.equal(packing.id, 'packing');
  assert.equal(para.type, 'paragraph');
  assert.ok(!JSON.stringify(para).includes('{i:'), 'the index entry is dropped');
  const callouts = rest.filter((b) => b.type === 'callout');
  assert.deepEqual(callouts.map((c) => [c.tone, text(c)]), [
    ['neutral', 'An aside.'],
    ['neutral', 'A blurb.'],
    ['warning', 'Check the weather.'],
    ['success', 'Start early.'],
    ['danger', 'Never go alone.'],
    ['info', 'The hut is open.'],
    ['neutral', 'Why so early?'],
    ['neutral', 'Talk it over.'],
    ['neutral', 'Pack a bag.'],
  ]);
  const figures = rest.filter((b) => b.type === 'figure');
  assert.deepEqual(figures[0], { type: 'figure', caption: 'The map', child: { type: 'image', src: './resources/map.png', alt: 'Trail map' } });
  assert.equal(figures[1].caption, 'Gear');
  assert.equal(figures[1].id, 'gear');
  assert.equal(figures[1].child.type, 'table');
  const code = rest.find((b) => b.type === 'code');
  assert.deepEqual(code, { type: 'code', value: 'puts "go"', lang: 'ruby', filename: 'plan.rb' });
  assert.ok(rest.some((b) => b.type === 'divider'), 'the page break is a divider');
  assert.equal(rest.at(-1).type, 'footnote');
  assert.ok(!JSON.stringify(doc).includes('MarkuaAttr'), 'no placeholder is left in the doc');
  const codes = notices.map((n) => n.code);
  assert.equal(codes.filter((c) => c === MARKUA_PART).length, 1);
  assert.equal(codes.filter((c) => c === MARKUA_INDEX_DROPPED).length, 1);
  assert.deepEqual(notices.filter((n) => n.code === MARKUA_BLURB_TONE).map((n) => n.kind), ['question', 'discussion', 'exercise']);
  assert.ok(!codes.includes(MARKUA_ATTRIBUTE_DROPPED), JSON.stringify(notices));
});

test('other attribute keys drop with one notice per key; an image that is no relative path is dropped', () => {
  const { doc, notices } = fromMarkua('{colour: red, width: 3}\nOne.\n\n{colour: blue}\nTwo.\n\n![far](https://example.test/x.png)\n\n![up](../secret.png)\n');
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(notices.filter((n) => n.code === MARKUA_ATTRIBUTE_DROPPED).map((n) => n.key), ['colour', 'width']);
  assert.ok(!JSON.stringify(doc).includes('example.test') && !JSON.stringify(doc).includes('secret.png'));
  assert.equal(notices.find((n) => n.code === MARKUA_IMAGE_DROPPED).count, 2);
});

test('{ } < > in doc text stay text', () => {
  const { doc } = fromMarkua('Keep {braces}, <b>tags</b>, <script>x</script> and a < b > c as text.\n\nW> Also <i>here</i> {too}.\n');
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(text(doc.blocks[0]), 'Keep {braces}, <b>tags</b>, <script>x</script> and a < b > c as text.');
  assert.equal(text(doc.blocks[1]), 'Also <i>here</i> {too}.');
});

test('hostile inputs end under 1 s with the budget notice', () => {
  const hostile = [
    '{caption: "x", alt: "y"}\n'.repeat(100_000),
    `${'A> '.repeat(60_000)}deep\n${'A> A> A> A> x\n'.repeat(60_000)}`,
    `{caption: "${'x'.repeat(1_000_000)}`,
  ];
  for (const input of hostile) {
    const { doc, notices } = underBudget(1000, () => fromMarkua(input, { budget: 200_000 }));
    assert.deepEqual(validate(doc), { ok: true });
    assert.ok(notices.some((n) => n.code === 'import_work_spent' && n.rule === 'budget'), JSON.stringify(notices.slice(0, 3)));
    const whole = underBudget(1000, () => fromMarkua(input));
    assert.deepEqual(validate(whole.doc), { ok: true });
  }
});
