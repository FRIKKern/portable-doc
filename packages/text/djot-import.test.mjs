// SPDX-License-Identifier: Apache-2.0
// fromDjot: a Djot page reads as a doc, its marks, links, lists, tables, divs, notes and maths as their
// blocks, { } < > in its words stay words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDjot } from './djot-import.js';
import { format } from './formats/djot.js';
import { toDjot } from './writers/djot.js';

const t = (value) => ({ type: 'text', value });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const PAGE = `# Field guide

{#intro .lead}
## Set up

_em_ *strong* \`co*de*\` {= hi =} {+ in +} {- out -} x^2^ H~2~O.
See [the site](https://example.com/a), [the list][site] and a note[^1].

![The map](img/map.png)

- [ ] pack
- [x] go
  - nested

| Name | Count |
|------|------:|
| beans | \`a|b\` |

^ Supplies

\`\`\` js
first();
\`\`\`

> quoted
> > deeper

::: warning
Back up first.

More.
:::

::: aside
Plain words.
:::

***

$$\`e = mc^2\`

Inline $\`x^2\` maths.

[site]: https://example.com/b
[^1]: The note words.
`;

test('a Djot page reads as a title, headings, marks, links, an image, a task list, a captioned table, code, a quote, divs, a divider, maths and notes', () => {
  const { doc, notices } = fromDjot(PAGE);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'image', 'list', 'figure', 'code', 'blockquote', 'callout', 'section', 'divider', 'equation', 'paragraph', 'footnote']);
  const [heading, para, image, list, figure, code, quote, callout, section, , equation, inlineMaths, notes] = doc.blocks;
  assert.deepEqual(heading, { type: 'heading', level: 2, content: [t('Set up')], id: 'intro' });
  assert.deepEqual(para.content, [
    { type: 'em', children: [t('em')] },
    t(' '),
    { type: 'strong', children: [t('strong')] },
    t(' '),
    { type: 'code', value: 'co*de*' },
    t(' hi '),
    { type: 'underline', children: [t('in')] },
    t(' '),
    { type: 'strikethrough', children: [t('out')] },
    t(' x'),
    { type: 'text', value: '2', marks: ['sup'] },
    t(' H'),
    { type: 'text', value: '2', marks: ['sub'] },
    t('O. See '),
    { type: 'link', href: 'https://example.com/a', children: [t('the site')] },
    t(', '),
    { type: 'link', href: 'https://example.com/b', children: [t('the list')] },
    t(' and a note[1].'),
  ]);
  assert.deepEqual(image, { type: 'image', src: 'img/map.png', alt: 'The map' });
  assert.deepEqual(list, {
    type: 'list',
    ordered: false,
    task: true,
    items: [
      { content: [t('pack')], checked: false },
      { content: [t('go')], checked: true, children: [{ type: 'list', ordered: false, items: [[t('nested')]] }] },
    ],
  });
  assert.deepEqual(figure, { type: 'figure', caption: 'Supplies', child: { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [{ type: 'code', value: 'a|b' }]]] } });
  assert.deepEqual(code, { type: 'code', value: 'first();', lang: 'js' });
  assert.deepEqual(quote, { type: 'blockquote', content: [t('quoted deeper')] });
  assert.deepEqual(callout, { type: 'callout', tone: 'warning', content: [t('Back up first.')], slots: { body: [{ type: 'paragraph', content: [t('More.')] }] } });
  assert.deepEqual(section, { type: 'section', blocks: [{ type: 'paragraph', content: [t('Plain words.')] }] });
  assert.deepEqual(equation, { type: 'equation', tex: 'e = mc^2', display: true });
  assert.deepEqual(inlineMaths.content, [t('Inline '), { type: 'code', value: 'x^2' }, t(' maths.')]);
  assert.deepEqual(notes, { type: 'footnote', notes: [{ text: 'The note words.' }] });
  assert.deepEqual(notices.map((n) => [n.code, n.kind, n.count, n.path]), [
    ['markup_kept_as_text', 'highlight', 1, '/blocks/1'],
    ['markup_kept_as_text', 'aside', 1, '/blocks/8'],
    ['djot_attributes_dropped', undefined, 1, '/blocks/0'],
  ]);
});

test('{ } < > in the words stay words, an escaped mark is its character, and inline attributes are dropped', () => {
  const { doc, notices } = fromDjot('a {b} <c> d > e } \\*f\\* [g]{.x} h{#i}\n');
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('a {b} <c> d > e } *f* g h')] }]);
  assert.deepEqual(notices.map((n) => [n.code, n.count]), [['djot_attributes_dropped', 2]]);
});

test('a closer after an even run of backslashes closes its mark or link; after an odd run it is a character', () => {
  const { doc, notices } = fromDjot('\\\\*a\\\\\\* b\\\\* \\*c* [x\\\\](https://e.com/) [y\\](https://e.com/) {=z\\\\=} n\n');
  assert.deepEqual(doc, { blocks: [{ type: 'paragraph', content: [t('\\'), { type: 'strong', children: [t('a\\* b\\')] }, t(' *c* '), { type: 'link', href: 'https://e.com/', children: [t('x\\')] }, t(' [y](https://e.com/) z\\ n')] }] });
  assert.deepEqual(notices.map((n) => n.code), ['markup_kept_as_text']);
  // A page cut by the budget keeps the marks it read before the cut, and ends on the budget notice.
  const page = Array.from({ length: 400 }, (_, i) => `*C:\\\\${i}\\\\* ok`).join('\n\n');
  const cut = fromDjot(page, { budget: 20_000 });
  assert.deepEqual(cut.doc.blocks[0], { type: 'paragraph', content: [{ type: 'strong', children: [t('C:\\0\\')] }, t(' ok')] });
  assert.equal(cut.notices.at(-1)?.code, 'import_work_spent');
  assert.equal(validate(cut.doc).ok, true);
});

test('a | splits table cells unless escaped or in a code span; an escaped ` or one in a longer span opens no span', () => {
  const rows = (page) => fromDjot(page).doc.blocks[0].rows;
  // An escaped backtick is a character: the | after it still ends its cell.
  assert.deepEqual(rows('| a\\`b | c |\n'), [[[t('a`b')], [t('c')]]]);
  // A span of two backticks holds a lone one, then closes: the | after it ends the cell.
  assert.deepEqual(rows('| ``a`b`` | c |\n'), [[[{ type: 'code', value: 'a`b' }], [t('c')]]]);
  assert.deepEqual(rows('| `x` | ``y`` | ``z```w`` | v |\n'), [[[{ type: 'code', value: 'x' }], [{ type: 'code', value: 'y' }], [{ type: 'code', value: 'z```w' }], [t('v')]]]);
  // An escaped backslash escapes nothing after it: the | splits. A | in a span or after one \\ does not.
  assert.deepEqual(rows('|a\\\\|b\\|c|`d|e`|\n'), [[[t('a\\')], [t('b|c')], [{ type: 'code', value: 'd|e' }]]]);
  // A span left open runs to the row's end, as it does in a paragraph, its last | in it.
  assert.deepEqual(rows('| a | `b | c |\n'), [[[t('a')], [{ type: 'code', value: 'b | c |' }]]]);
  // Rows and paragraphs of backtick runs, open or closed, read in linear time: a long run no run of its
  // length closes is looked past once, not once per backtick in it.
  const runs = Array.from({ length: 700 }, (_, k) => '`'.repeat(k + 1)).join(' x ');
  const long = `${'`'.repeat(100_000)} x ${'`'.repeat(200_000)}`;
  for (const page of [`|${runs}|`, `| ${long} |`, `|${'\\`|'.repeat(100_000)}`, runs, long]) {
    const { doc } = underBudget(1000, () => fromDjot(`${page}\n`));
    assert.equal(validate(doc).ok, true);
    assert.ok(strings(doc).join('').includes('`'));
  }
});

test("a row's last | ends it only when it is no escape: after an odd run of backslashes it is the last cell's words", () => {
  for (const [row, want] of [
    ['| a \\|', [[t('a |')]]],
    ['| a \\\\|', [[t('a \\')]]],
    ['| a \\| |', [[t('a |')]]],
    ['| a \\\\\\|', [[t('a \\|')]]],
    ['| a | b \\|', [[t('a')], [t('b |')]]],
  ]) {
    const { doc } = fromDjot(`${row}\n`);
    assert.equal(validate(doc).ok, true, row);
    assert.deepEqual(doc.blocks[0].rows, [want], row);
  }
});

test('an unsafe address, or an image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromDjot('[bad](javascript:alert) [up](../secret.dj) ![out](../x.png) ![root](/etc/x.png) ![js](javascript:x.png)\n');
  assert.equal(validate(doc).ok, true);
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(strings(doc.blocks[0]).join(''), 'bad up out root js');
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['paragraph', 'list']);
  assert.deepEqual(format.ends, ['dj', 'djot']);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['50,000 nested > quotes', `${'> '.repeat(50_000)}word\n`, undefined],
    ['100,000 unclosed _ runs', '_word '.repeat(100_000), { budget: 500_000 }],
    ['20,000 nested ::: divs', `${'::: note\n'.repeat(20_000)}word\n`, undefined],
  ];
  for (const [what, input, limits] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromDjot(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.ok(strings(doc).join(' ').includes('word'), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ['*a ', '_a ', '[a ', `*a${'\\'.repeat(63)}* `, `[a${'\\'.repeat(63)}] `, `{+a${'\\'.repeat(63)}+} `, '\\', '![a](', '`a ', '{=a ', '{.a ', '{a="', '<http:a ', '[^a ', '$`', '|a`|', '```\n', ':::\n']) {
    const { doc } = underBudget(1000, () => fromDjot(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '#', '|', '||', '|-|', '```', '{', '{#}', '{#a}', '[^1]', '[^1]:', '> ', '::: ', ':::', '$`', '![](', '[]()', '- [ ]', '1.', '^ x', '***', '{=html}', '`x`{=html}', '\\', '*', '_ _']) {
    assert.equal(validate(fromDjot(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});

test("a link's address holds balanced ( ), so a link toDjot writes to a page like Mercury_(planet) reads back whole", () => {
  const href = 'https://en.wikipedia.org/wiki/Mercury_(planet)';
  const para = [t('See '), { type: 'link', href, children: [t('the planet')] }, t(' now.')];
  assert.equal(toDjot([{ type: 'paragraph', content: para }]), `See [the planet](${href}) now.\n`);
  assert.deepEqual(fromDjot(toDjot([{ type: 'paragraph', content: para }])).doc.blocks, [{ type: 'paragraph', content: para }]);
  // Nested pairs, and a ( in the link's words, pair with their own ).
  const link = (words, to) => ({ type: 'link', href: to, children: [t(words)] });
  assert.deepEqual(fromDjot('[f (x](https://x.org/f((1))(2)) and [g](https://x.org/g)\n').doc.blocks, [
    { type: 'paragraph', content: [link('f (x', 'https://x.org/f((1))(2)'), t(' and '), link('g', 'https://x.org/g')] },
  ]);
  // A ( that never closes makes no link, as in djot.js: its words stay words.
  assert.deepEqual(fromDjot('[a](https://x.org/b(c) d\n').doc.blocks, [{ type: 'paragraph', content: [t('[a](https://x.org/b(c) d')] }]);
  // Pairs are found in one pass: 300 kB of open ( and of links reads in linear time, every word exact.
  const open = '[a]((b '.repeat(40_000);
  assert.deepEqual(underBudget(1000, () => fromDjot(open)).doc.blocks, [{ type: 'paragraph', content: [t(open.trim())] }]);
  const many = '[a](b(c)) '.repeat(30_000);
  const read = underBudget(1000, () => fromDjot(many)).doc.blocks;
  assert.equal(read.length, 1);
  assert.equal(read[0].content.filter((n) => n.type === 'link' && n.href === './b(c)').length, 30_000);
});

test('a quote\'s last paragraph "— name", which toDjot writes for its cite, reads back as that cite', () => {
  const quote = (content, cite) => ({ type: 'blockquote', content, ...(cite ? { cite } : {}) });
  const read = (s) => {
    const { doc } = fromDjot(s);
    assert.equal(validate(doc).ok, true, s);
    return doc.blocks;
  };
  // Round trip: a quote and its cite, written and read back whole.
  const one = quote([t('Leave no trace.')], 'Ranger Ada');
  assert.equal(toDjot({ blocks: [one] }), '> Leave no trace.\n>\n> — Ranger Ada\n');
  assert.deepEqual(read(toDjot({ blocks: [one] })), [one]);
  // A cite holding marks toDjot escapes reads back as its words; marked quote words and a block after it too.
  const marked = quote([{ type: 'strong', children: [t('Pack')] }, t(' light.')], 'A*B & [co] _x_');
  const after = { type: 'paragraph', content: [t('After.')] };
  assert.equal(toDjot({ blocks: [marked, after] }), '> *Pack* light.\n>\n> — A\\*B & \\[co\\] \\_x\\_\n\nAfter.\n');
  assert.deepEqual(read(toDjot({ blocks: [marked, after] })), [marked, after]);
  // A quote whose own words start with a dash keeps them; only its last paragraph is the cite.
  const dashed = quote([t('— not a cite')], 'Bo');
  assert.deepEqual(read(toDjot({ blocks: [dashed] })), [dashed]);
  // Not a cite: "— name" in the quote's paragraph, with more lines under it, alone, a lone dash, or no space after it.
  assert.deepEqual(read('> Words.\n> — Ada\n'), [quote([t('Words. — Ada')])]);
  assert.deepEqual(read('> Words.\n>\n> — Ada\n> more\n'), [quote([t('Words.\n— Ada more')])]);
  assert.deepEqual(read('> — Ada\n'), [quote([t('— Ada')])]);
  assert.deepEqual(read('> Words.\n>\n> —\n'), [quote([t('Words.\n—')])]);
  assert.deepEqual(read('> Words.\n>\n> —Ada\n'), [quote([t('Words.\n—Ada')])]);
  // A quote of many paragraphs keeps the ones before its cite, each after a line break, as before.
  assert.deepEqual(read('> a\n>\n> b\n>\n> — Ada\n'), [quote([t('a\nb')], 'Ada')]);
});

test('quotes with a cite read in linear time', () => {
  for (const input of ['> a\n>\n> — b\n\n'.repeat(30_000), `> a\n${'>\n'.repeat(150_000)}> — b\n`, `> a\n>\n> — ${'b '.repeat(150_000)}\n`]) {
    const { doc } = underBudget(1000, () => fromDjot(input));
    assert.equal(validate(doc).ok, true);
  }
});

test("a * or _ in a link's address or in code ends no mark, so a marked link toDjot writes reads back whole", () => {
  const para = (...content) => ({ type: 'paragraph', content });
  const link = (href, words) => ({ type: 'link', href, children: [t(words)] });
  const read = (s) => fromDjot(s).doc.blocks;
  for (const [kind, href] of [['strong', 'https://example.com/a*b'], ['em', 'https://example.com/a_b'], ['strong', 'https://example.com/w/A*_(b*c)']]) {
    const one = para({ type: kind, children: [t('see '), link(href, 'the page'), t(' now')] });
    assert.deepEqual(read(toDjot({ blocks: [one] })), [one]);
    const alone = para({ type: kind, children: [link(href, 'page')] });
    assert.deepEqual(read(toDjot({ blocks: [alone] })), [alone]);
  }
  // {* *} and a mark around code holding its end mark read the same way.
  assert.deepEqual(read('{*a [l](https://example.com/a*}b) c*}\n'), [para({ type: 'strong', children: [t('a '), link('https://example.com/a*}b', 'l'), t(' c')] })]);
  assert.deepEqual(read('*a `b*` c*\n'), [para({ type: 'strong', children: [t('a '), { type: 'code', value: 'b*' }, t(' c')] })]);
  // A ( ) with no [ ] before it is words, and a * in it still ends the mark.
  assert.deepEqual(read('*a](b*c) d*\n'), [para({ type: 'strong', children: [t('a](b')] }, t('c) d*'))]);
  assert.deepEqual(read('*a [x] (b*c) d*\n'), [para({ type: 'strong', children: [t('a [x] (b')] }, t('c) d*'))]);
  // A note's [^ ] opens no link, so a ( ) after it is words; a ` in attributes opens no code span.
  assert.deepEqual(read('*a[^1](b*c)\n\n[^1]: Note\n')[0], para({ type: 'strong', children: [t('a[1](b')] }, t('c)')));
  assert.deepEqual(read('word{title="`"} *bold*\n'), [para(t('word '), { type: 'strong', children: [t('bold')] })]);
  // Attributes whose quoted value holds a { are skipped whole too, as the loop reads them.
  assert.deepEqual(read('w{title="{`"} *bold*\n'), [para(t('w '), { type: 'strong', children: [t('bold')] })]);
  assert.deepEqual(read('w{#a .b k=v %c%} `*` *bold*\n'), [para(t('w '), { type: 'code', value: '*' }, t(' '), { type: 'strong', children: [t('bold')] })]);
});

test('marks around many links and code spans read in linear time', () => {
  for (const unit of ['*a [l](https://x.org/b*c) ', '_`a_` ', '[x](y*', '*[', '`*` ', '*[^1](', '{a="`*', '*{#a{.b `', '*{%" a=% b=" x* ', '{%" a=% b=" x ', '{a=" ', '{#a ', '{k=v %c', '{.b{"']) {
    const { doc } = underBudget(1000, () => fromDjot(unit.repeat(Math.ceil(200_000 / unit.length))));
    assert.equal(validate(doc).ok, true);
  }
  // A { } early on whose quoted value holds a { and a ` hides no mark's end after it, in linear time.
  const { doc } = underBudget(1000, () => fromDjot(`w{title="{\`"} ${'*{%" a=% b=" x* '.repeat(12_500)}`));
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.blocks[0].content.filter((n) => n.type === 'strong').length, 12_500);
});
