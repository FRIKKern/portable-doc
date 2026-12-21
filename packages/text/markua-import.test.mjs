// SPDX-License-Identifier: Apache-2.0
// fromMarkua: a Leanpub manuscript reads as Markdown plus Markua's blurbs, attribute lines, page breaks and
// index entries; images come only from the manuscript's folder; { } < > in its text stay text; hostile
// inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/markua.js';
import { toMarkua } from './writers/markua.js';
import { MARKUA_ATTRIBUTE_DROPPED, MARKUA_IMAGE_DROPPED, MARKUA_INDEX_DROPPED, MARKUA_PART, MARKUA_TONE_NONE, fromMarkua } from './markua-import.js';

/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);
const words = (x) => strings(x).join(' ');

const BOOK = `{class: part}
# Part One

## Packing

Pack water{i: "water"} before noon.[^1]

A> An aside.

B> A blurb.

W> Leave before dark.

T> Check the stove.

E> Never cook in the tent.

I> The lake is cold.

Q> Who carries the map?

D> Talk it over.

X> Light the stove.

{caption: "The map", alt: "A map of the camp"}
![Camp](resources/map.png)

{caption: "Gear"}
| Item | Count |
|------|-------|
| tent | 1 |

{title: "pack.rb", format: ruby}
\`\`\`
puts "pack"
\`\`\`

{pagebreak}

{id: last-word, width: 50}
The end.

[^1]: Two litres.
`;

test('a manuscript imports its part heading, blurbs, captioned image, table and code, page break, id, footnote and index entry', () => {
  const { doc, notices } = fromMarkua(BOOK);
  assert.deepEqual(validate(doc), { ok: true });
  const [part, h2, para, ...rest] = doc.blocks;
  assert.deepEqual([part.type, part.level, words(part)], ['heading', 1, 'Part One']);
  assert.deepEqual([h2.type, h2.level], ['heading', 2]);
  // The index entry is left out of the words; the footnote marker stays.
  assert.ok(words(para).includes('Pack water before noon.'), words(para));
  const callouts = rest.slice(0, 9);
  assert.deepEqual(callouts.map((b) => b.type), Array(9).fill('callout'));
  assert.deepEqual(callouts.map((b) => b.tone), ['neutral', 'neutral', 'warning', 'success', 'danger', 'info', 'info', 'info', 'info']);
  assert.ok(words(callouts[2]).includes('Leave before dark.'));
  const [image, table, code, divider, end, notes] = rest.slice(9);
  assert.deepEqual(image, { type: 'figure', caption: 'The map', child: { type: 'image', src: 'resources/map.png', alt: 'A map of the camp' } });
  assert.deepEqual([table.type, table.caption, table.child.type], ['figure', 'Gear', 'table']);
  assert.deepEqual(code, { type: 'figure', caption: 'pack.rb', child: { type: 'code', value: 'puts "pack"', lang: 'ruby' } });
  assert.deepEqual(divider, { type: 'divider' });
  assert.deepEqual([end.type, end.id, words(end.content)], ['paragraph', 'last-word', 'The end.']);
  assert.equal(notes.type, 'footnote');
  assert.ok(words(notes).includes('Two litres.'));
  assert.deepEqual(rest.length, 15);
  const codes = notices.map((n) => n.code);
  assert.deepEqual(codes, [MARKUA_PART, MARKUA_TONE_NONE, MARKUA_INDEX_DROPPED, MARKUA_ATTRIBUTE_DROPPED]);
  assert.deepEqual(notices[1].kinds, ['Q', 'D', 'X']);
  assert.deepEqual([notices[3].key, notices[3].line], ['width', 41]);
  assert.equal(notices[0].line, 1);
});

test('an image from outside the manuscript folder is its words, never an address', () => {
  const { doc, notices } = fromMarkua('![Far](https://example.com/x.png)\n\n![](../secret.png)\n\n![](javascript:alert(1))\n');
  assert.deepEqual(validate(doc), { ok: true });
  // The javascript: image is the Markdown read's, which never shows an unsafe address, not even as text.
  assert.deepEqual(doc.blocks.map((b) => b.type), ['paragraph', 'paragraph']);
  assert.ok(!strings(doc.blocks.map(({ type, ...b }) => Object.keys(b))).some((k) => k === 'src' || k === 'href'));
  assert.equal(words(doc.blocks[0]), 'Far');
  assert.equal(words(doc.blocks[1]), '../secret.png');
  assert.deepEqual(notices.filter((n) => n.code === MARKUA_IMAGE_DROPPED).length, 2);
});

test('percent-encoded .. steps and malformed escapes never leave the manuscript folder or throw', () => {
  const dropped = [
    ['![Lower](%2e%2e/secret.png)', 'Lower'],
    ['![](%2E%2E/secret.png)', '%2E%2E/secret.png'],
    ['![Nested](resources/%2e%2e/secret.png)', 'Nested'],
    ['![Upper](resources/%2E%2E/secret.png)', 'Upper'],
    ['![MixedA](resources/%2e./secret.png)', 'MixedA'],
    ['![MixedB](resources/.%2e/secret.png)', 'MixedB'],
    ['![Slash](%2e%2e%2fsecret.png)', 'Slash'],
    ['![Backslash](%2e%2e%5csecret.png)', 'Backslash'],
    ['![Root](%2fetc/passwd)', 'Root'],
    ['![MalformedTrav](%2e%2e/bad%ZZ.png)', 'MalformedTrav'],
    ['![QueryBypass](resources/%3f/%2e%2e/secret.png)', 'QueryBypass'],
    ['![RawAngle](resources/chart<draft>.png)', 'RawAngle'],
    ['![EncAngleTrav](resources/chart%3Cdraft%3E/%2e%2e/%2e%2e/secret.png)', 'EncAngleTrav'],
  ];
  const { doc, notices } = fromMarkua(dropped.map(([md]) => md).join('\n\n'));
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(doc.blocks.map((b) => b.type), dropped.map(() => 'paragraph'));
  assert.deepEqual(doc.blocks.map((b) => words(b)), dropped.map(([, expected]) => expected));
  assert.ok(!strings(doc.blocks.map(({ type, ...b }) => Object.keys(b))).some((k) => k === 'src' || k === 'href'));
  assert.equal(notices.filter((n) => n.code === MARKUA_IMAGE_DROPPED).length, dropped.length);

  // Legitimate percent-encoded and literal-%/literal-%XX filenames inside the folder stay images without throwing.
  const kept = fromMarkua(
    [
      '![Spaced](resources/my%20map.png)',
      '![Percent](resources/100%25.png)',
      '![RawPercent](resources/100%.png)',
      '![Dots](resources/a..b.png)',
      '![LitColon](file%253a.png)',
      '![LitSlash](%252fchart.png)',
      '![LitHex](resources/100%252e.png)',
      '![LitDots](%252e%252e/chart.png)',
      '![EncHash](edition%23..%23draft.png)',
      '![EncQuery](edition%3f..%3fdraft.png)',
      '![LeadHash](%23draft.png)',
      '![LeadQuery](%3fdraft.png)',
      '![Chart](resources/chart%3Cdraft%3E.png)',
    ].join('\n\n'),
  );
  assert.deepEqual(validate(kept.doc), { ok: true });
  assert.deepEqual(kept.notices, []);
  assert.deepEqual(kept.doc.blocks, [
    { type: 'image', src: 'resources/my%20map.png', alt: 'Spaced' },
    { type: 'image', src: 'resources/100%25.png', alt: 'Percent' },
    { type: 'image', src: 'resources/100%.png', alt: 'RawPercent' },
    { type: 'image', src: 'resources/a..b.png', alt: 'Dots' },
    { type: 'image', src: 'file%253a.png', alt: 'LitColon' },
    { type: 'image', src: '%252fchart.png', alt: 'LitSlash' },
    { type: 'image', src: 'resources/100%252e.png', alt: 'LitHex' },
    { type: 'image', src: '%252e%252e/chart.png', alt: 'LitDots' },
    { type: 'image', src: 'edition%23..%23draft.png', alt: 'EncHash' },
    { type: 'image', src: 'edition%3f..%3fdraft.png', alt: 'EncQuery' },
    { type: 'image', src: '%23draft.png', alt: 'LeadHash' },
    { type: 'image', src: '%3fdraft.png', alt: 'LeadQuery' },
    { type: 'image', src: 'resources/chart%3Cdraft%3E.png', alt: 'Chart' },
  ]);
  // Round-trip via Markua writer preserves percent-encoded angle brackets as an image block.
  const written = toMarkua({ blocks: [kept.doc.blocks.at(-1)] });
  assert.deepEqual(fromMarkua(written).doc.blocks, [{ type: 'image', src: 'resources/chart%3Cdraft%3E.png', alt: 'Chart' }]);
});

test('Markdown fallback image blocks apply the same Markua folder policy everywhere', () => {
  const md = [
    '  ![Indent](../secret.png)',
    "![Title](../secret.png 't')",
    '![Angle](<../secret.png>)',
    '<img src="../secret.png" alt="Html">',
    '<p><img src="../secret.png" alt="HtmlP"></p>',
    '<figure><img src="../secret.png" alt="FigAlt"><figcaption>FigCap</figcaption></figure>',
    'A> Lead\nA>\nA> ![Blurb](../secret.png)',
    '![Ref][r]\n\n[r]: ../secret.png',
    "![Http](https://example.com/x.png 't')",
  ].join('\n\n');
  const { doc, notices } = fromMarkua(md);
  assert.deepEqual(validate(doc), { ok: true });
  assert.ok(!strings(doc.blocks.map(({ type, ...b }) => Object.keys(b))).some((k) => k === 'src'));
  const hasImageBlock = (v) => (Array.isArray(v) ? v.some(hasImageBlock) : v && typeof v === 'object' ? v.type === 'image' || Object.values(v).some(hasImageBlock) : false);
  assert.equal(hasImageBlock(doc.blocks), false);
  const allWords = words(doc);
  for (const label of ['Indent', 'Title', 'Angle', 'Html', 'HtmlP', 'FigAlt', 'FigCap', 'Blurb', 'Ref', 'Http']) {
    assert.ok(allWords.includes(label), label);
  }
  assert.equal(notices.filter((n) => n.code === MARKUA_IMAGE_DROPPED).length, 9);

  // Encoded Markdown-fallback variants also emit zero image blocks.
  const enc = fromMarkua('  ![IndentEnc](%2e%2e/secret.png)\n\n<p><img src="%2e%2e/secret.png" alt="HtmlEnc"></p>\n');
  assert.deepEqual(validate(enc.doc), { ok: true });
  assert.equal(hasImageBlock(enc.doc.blocks), false);
  assert.ok(!strings(enc.doc.blocks.map(({ type, ...b }) => Object.keys(b))).some((k) => k === 'src'));

  // Legitimate in-folder images parsed via Markdown fallback (e.g. inside a blurb body) remain images.
  const validBlurb = fromMarkua('A> Lead\nA>\nA> ![Ok](./resources/a.png)\n');
  assert.deepEqual(validate(validBlurb.doc), { ok: true });
  assert.deepEqual(validBlurb.notices, []);
  assert.equal(validBlurb.doc.blocks[0].type, 'callout');
  assert.deepEqual(validBlurb.doc.blocks[0].slots.body, [{ type: 'image', src: './resources/a.png', alt: 'Ok' }]);
});

test('Markua caption and alt attributes survive when a fallback or direct image is dropped', () => {
  const fallback = fromMarkua('{caption: "Manuscript caption", alt: "Edited alt"}\n![Original alt](../sample.png \'Title\')\n');
  assert.deepEqual(validate(fallback.doc), { ok: true });
  assert.deepEqual(fallback.doc.blocks, [{ type: 'paragraph', content: [{ type: 'text', value: 'Edited alt Manuscript caption' }] }]);
  assert.deepEqual(fallback.notices.map((n) => n.code), [MARKUA_IMAGE_DROPPED]);

  const direct = fromMarkua('{id: fig-sample, caption: "Manuscript caption", alt: "Edited alt"}\n![Original alt](../sample.png)\n');
  assert.deepEqual(validate(direct.doc), { ok: true });
  assert.deepEqual(direct.doc.blocks, [{ id: 'fig-sample', type: 'paragraph', content: [{ type: 'text', value: 'Edited alt Manuscript caption' }] }]);
  assert.deepEqual(direct.notices.map((n) => n.code), [MARKUA_IMAGE_DROPPED]);
  assert.equal(direct.notices[0].line, 2);
});

test('an image alt holding [ ] or another escaped mark reads back from toMarkua as that image', () => {
  const alts = ['a [b] c', 'a ]b', 'x [y', 'back \\ slash', 'star * and {brace}'];
  const doc = {
    blocks: [
      ...alts.map((alt) => ({ type: 'image', src: 'resources/a.png', alt })),
      { type: 'figure', caption: 'Map', child: { type: 'image', src: 'resources/m.png', alt: 'the [old] map' } },
    ],
  };
  const read = fromMarkua(toMarkua(doc));
  assert.deepEqual(read.doc, doc);
  assert.deepEqual(read.notices, []);
  // With no attribute line the alt is still read, each escape as its character.
  const bare = fromMarkua('![a \\[b\\] c \\* d \\\\ e](resources/a.png)\n');
  assert.deepEqual(bare, { doc: { blocks: [{ type: 'image', src: 'resources/a.png', alt: 'a [b] c * d \\ e' }] }, notices: [] });
});

test('an image line holding a long run of backslashes or brackets reads in under 1 s', () => {
  for (const input of [`![${'\\'.repeat(200_000)}`, `![${'\\]'.repeat(100_000)}(x`, `![${'\\['.repeat(100_000)}](resources/a.png)`]) {
    const { doc } = underBudget(1000, () => fromMarkua(input));
    assert.equal(validate(doc).ok, true);
  }
});

test('sanitizeBlock traverses only schema-defined block-container slots, leaving chart.series data untouched', () => {
  const chart = { type: 'chart', kind: 'bar', series: [{ type: 'image', name: 'Synthetic series', data: [1, 2] }] };
  const fenced = fromMarkua(`\`\`\`portabledoc\n${JSON.stringify([chart])}\n\`\`\`\n`);
  assert.deepEqual(validate(fenced.doc), { ok: true });
  assert.deepEqual(fenced.doc.blocks, [chart]);
  assert.deepEqual(fenced.notices, []);

  // Nested schema-defined block containers (e.g. expandable.blocks) still enforce the folder policy.
  const exp = fromMarkua('<details><summary>More</summary>\n\n![Inside](../secret.png \'t\')\n\n</details>\n');
  assert.deepEqual(validate(exp.doc), { ok: true });
  assert.equal(exp.doc.blocks[0].type, 'expandable');
  assert.deepEqual(exp.doc.blocks[0].blocks, [{ type: 'paragraph', content: [{ type: 'text', value: 'Inside' }] }]);
  assert.deepEqual(exp.notices.map((n) => [n.code, n.path]), [[MARKUA_IMAGE_DROPPED, '/blocks/0/blocks/0']]);
});

test('{ } < > in the text stay text, in paragraphs and blurbs alike', () => {
  const { doc } = fromMarkua('Keep { braces } and 1 < 2 > 0 as written.\n\n{not an attribute}\n\nI> A tip with {x} and a < b > c.\n');
  assert.deepEqual(validate(doc), { ok: true });
  const all = words(doc);
  for (const kept of ['Keep { braces } and 1 < 2 > 0 as written.', '{not an attribute}', 'A tip with {x} and a < b > c.']) assert.ok(all.includes(kept), kept);
});

test('the format file reads .markua by its ending alone and carries its sample', () => {
  assert.deepEqual(format.ends, ['markua']);
  assert.equal(format.root('', 'markua'), true);
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'callout', 'figure', 'footnote']);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['100,000 attribute lines with no block after them', '{caption: "x", alt: "word"}\n'.repeat(100_000), { budget: 500_000 }, 'word'],
    ['60,000 nested A> lines', Array.from({ length: 60_000 }, (_, i) => `${'A> '.repeat(1 + (i % 30))}word`).join('\n'), { budget: 2_000_000 }, 'word'],
    ['an unclosed {caption: of 1 MB', `{caption: "${'word '.repeat(200_000)}`, { budget: 500_000 }, 'word'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromMarkua(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(words(doc).includes(word), what);
  }
  // Unclosed openers on one line of 300 kB each read in under 1 s.
  for (const unit of ['{i: ', '{caption: "', '{', 'A> ', '![](', '{a, ', 'x{i:"}']) {
    const { doc } = underBudget(1000, () => fromMarkua(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('a { or {i: the doc holds reads back from toMarkua as written, not as an index entry', () => {
  const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
  const said = (content) => content.map((n) => n.value).join('');
  const docs = [
    [t('see {i: x} here')],
    [t('a {i:b} c {d}')],
    [t('call '), t('{i: "term"}', ['code'])],
    [t('call '), t('a`{i: y}', ['code']), t(' then {i: z}')],
  ];
  for (const content of docs) {
    const written = toMarkua({ blocks: [{ type: 'paragraph', content }] });
    const { doc, notices } = fromMarkua(written);
    assert.deepEqual(notices, [], written);
    assert.equal(said(doc.blocks[0].content), said(content), written);
    assert.equal(doc.blocks.length, 1, written);
    assert.equal(validate(doc).ok, true, written);
  }
  // A heading keeps it too.
  const heading = fromMarkua(toMarkua({ blocks: [{ type: 'heading', level: 2, content: [t('The {i: x} key')] }] }));
  assert.equal(said(heading.doc.blocks[0].content), 'The {i: x} key');
  // A real entry next to an escaped one is still left out, and one after an escaped backslash too.
  const mixed = fromMarkua('Keep \\{i: x\\} and drop{i: "y"}, and \\\\{i: z} too, `{i: w}` kept.');
  assert.equal(said(mixed.doc.blocks[0].content), 'Keep {i: x} and drop, and \\ too, {i: w} kept.');
  assert.equal(mixed.notices.find((n) => n.code === MARKUA_INDEX_DROPPED)?.entries, 2);
});

test('index entries among backtick runs of every length read in under 1 s', () => {
  const runs = Array.from({ length: 700 }, (_, k) => `${'`'.repeat(k + 1)}x {i: y}`).join(' ');
  for (const input of [runs, `{i: ${'` '.repeat(150_000)}`, '{i:} `'.repeat(60_000), '\\`{i: x}'.repeat(40_000)]) {
    const { doc } = underBudget(1000, () => fromMarkua(input));
    assert.equal(validate(doc).ok, true);
  }
});

test('a list of ☐ and ☒ items, which toMarkua writes for a checklist, reads back as that checklist', () => {
  const t = (value) => ({ type: 'text', value });
  const blocks = [
    { type: 'list', ordered: false, task: true, items: [{ content: [t('pack water')], checked: true }, { content: [t('check the stove')], checked: false }] },
    {
      type: 'list', ordered: true, start: 4, task: true, items: [
        { content: [{ type: 'strong', children: [t('bold')] }, t(' first')], checked: true },
        { content: [], checked: false, children: [{ type: 'list', ordered: false, task: true, items: [{ content: [t('nested')], checked: true }] }] },
      ],
    },
  ];
  const inside = { type: 'list', ordered: false, task: true, items: [{ content: [t('inside')], checked: false }] };
  const written = toMarkua({ blocks: [...blocks, { type: 'callout', tone: 'tip', slots: { body: [inside] } }] });
  assert.equal(written, '- ☒ pack water\n- ☐ check the stove\n\n4. ☒ **bold** first\n5. ☐\n   - ☒ nested\n\nT> **Success**\nT>\nT> - ☐ inside\n');
  const { doc, notices } = fromMarkua(written);
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks.slice(0, 2), blocks);
  // The checklist in a blurb reads back too.
  assert.equal(doc.blocks[2].type, 'callout');
  assert.deepEqual(doc.blocks[2].slots.body, [inside]);
  // A list where only some items lead with a box is no checklist: its words stay as written.
  assert.deepEqual(fromMarkua('- ☐ a box\n- plain\n').doc.blocks, [{ type: 'list', ordered: false, items: [[t('☐ a box')], [t('plain')]] }]);
  // A box with no space after it is a word, not a box.
  assert.deepEqual(fromMarkua('- ☒done\n').doc.blocks, [{ type: 'list', ordered: false, items: [[t('☒done')]] }]);
});

test('a long checklist and one nested deep read in under 1 s', () => {
  const long = '- ☒ done\n- ☐ to do\n'.repeat(20_000);
  const { doc } = underBudget(1000, () => fromMarkua(long));
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.blocks[0].task, true);
  const deep = Array.from({ length: 200 }, (_, k) => `${'  '.repeat(k)}- ☐ level ${k}`).join('\n');
  const nested = underBudget(1000, () => fromMarkua(deep));
  assert.equal(validate(nested.doc).ok, true);
});
