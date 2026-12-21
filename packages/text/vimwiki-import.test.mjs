// SPDX-License-Identifier: Apache-2.0
// fromVimwiki: a VimWiki page reads as a doc with its %title and :tags:, its addresses pass safeUrl and
// safeImageUrl, the words of the page stay words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/vimwiki.js';
import { fromVimwiki } from './vimwiki-import.js';
import { toVimwiki } from './writers/vimwiki.js';

const t = (value) => ({ type: 'text', value });
const strong = (value) => ({ type: 'strong', children: [t(value)] });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);
const plainOf = (b) => strings(b.content).join('');

const PAGE = `%title Field guide
%nohtml
%template trail
:camping:gear:

= Set up =

*Bold _and italic_ done* and ~~gone~~ \`mono\` ^up^ ,,down,, in snake_case_words.
See [[Camp Site]], [[Camp Map|the map]], [[maps/North Ridge]], [[#Set up]] and https://example.com/a.
{{images/map.png|The map}}

- one
  * [X] packed
  * [.] half
  * [o] most
  * [ ] none
- two
  1. [O] nearly

Tent:: a shelter
Stove:: cooks
:: and warms

| Name | Count |
|------|-------|
| beans | [[Pack|4]] |

{{{python
print("{x}")
}}}

> Leave no trace
> behind you.

----
`;

test('a VimWiki page reads as a title, tags, headings, marks, links, an image, lists with task states, definitions, a table, code, a quote and a divider', () => {
  const { doc, notices } = fromVimwiki(PAGE);
  assert.deepEqual(notices, []);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.meta, { tags: ['camping', 'gear'] });
  assert.equal(JSON.stringify(doc).includes('trail'), false, '%nohtml and %template are left out');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'image', 'list', 'list', 'table', 'code', 'blockquote', 'divider']);
  const [heading, para, image, list, defs, table, code, quote] = doc.blocks;
  assert.deepEqual(heading, { type: 'heading', level: 1, content: [t('Set up')] });
  assert.deepEqual(para.content, [
    { type: 'strong', children: [t('Bold '), { type: 'em', children: [t('and italic')] }, t(' done')] },
    t(' and '),
    { type: 'strikethrough', children: [t('gone')] },
    t(' '),
    { type: 'code', value: 'mono' },
    t(' '),
    { type: 'text', value: 'up', marks: ['sup'] },
    t(' '),
    { type: 'text', value: 'down', marks: ['sub'] },
    t(' in snake_case_words. See '),
    { type: 'link', href: './camp-site.json', children: [t('Camp Site')] },
    t(', '),
    { type: 'link', href: './camp-map.json', children: [t('the map')] },
    t(', '),
    { type: 'link', href: './maps/north-ridge.json', children: [t('maps/North Ridge')] },
    t(', '),
    { type: 'link', href: '#set-up', children: [t('#Set up')] },
    t(' and '),
    { type: 'link', href: 'https://example.com/a', children: [t('https://example.com/a')] },
    t('.'),
  ]);
  assert.deepEqual(image, { type: 'image', src: 'images/map.png', alt: 'The map' });
  assert.equal(list.ordered, false);
  assert.deepEqual(list.items.map((i) => i.content), [[t('one')], [t('two')]]);
  const [boxes] = list.items[0].children;
  assert.equal(boxes.task, true);
  assert.deepEqual(boxes.items, [
    { content: [t('packed')], checked: true },
    { content: [t('half')], checked: false },
    { content: [t('most')], checked: false },
    { content: [t('none')], checked: false },
  ]);
  assert.deepEqual(list.items[1].children, [{ type: 'list', ordered: true, task: true, items: [{ content: [t('nearly')], checked: false }] }]);
  assert.deepEqual(defs, { type: 'list', ordered: false, items: [[strong('Tent'), t(': a shelter')], [strong('Stove'), t(': cooks; and warms')]] });
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [{ type: 'link', href: './pack.json', children: [t('4')] }]]] });
  assert.deepEqual(code, { type: 'code', value: 'print("{x}")', lang: 'python' });
  assert.deepEqual(quote, { type: 'blockquote', content: [t('Leave no trace behind you.')] });
});

test('an unsafe address, or a page or image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromVimwiki('[[javascript:alert(1)|bad]] [[../secret|up]] [[/etc/passwd|root]] {{../x.png|out}} {{/etc/x.png|abs}} {{javascript:x.png|js}}\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(plainOf(doc.blocks[0]), 'bad up root out abs js');
});

test('{ } < > in the page stay text, as written', () => {
  const { doc } = fromVimwiki('%title <b>{x}</b>\n\n== <i>{h}</i> ==\n\nA { brace } and <script>alert(1)</script> and *<i>*.\n\n| <x> | {y} |\n');
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, '<b>{x}</b>');
  assert.deepEqual(doc.blocks[0].content, [t('<i>{h}</i>')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <script>alert(1)</script> and '), strong('<i>'), t('.')]);
  assert.deepEqual(doc.blocks[2].rows, [[[t('<x>')], [t('{y}')]]]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.meta.tags, ['trip', 'gear']);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
  assert.deepEqual(format.ends, ['vimwiki'], 'the .wiki ending stays with the wiki formats that share it');
});

test("a mark's closer inside `code`, {{{code}}}, a [[link]] or an {{image}} never ends the mark, so marked words toVimwiki escapes read back whole", () => {
  const code = (value) => ({ type: 'code', value });
  const read = (s) => fromVimwiki(s).doc.blocks[0].content;
  const cases = [
    [[{ type: 'text', value: 'a*b', marks: ['strong'] }], '*a`*`b*\n', [{ type: 'strong', children: [t('a'), code('*'), t('b')] }]],
    [[{ type: 'text', value: 'snake_case', marks: ['em'] }], '_snake`_`case_\n', [{ type: 'em', children: [t('snake'), code('_'), t('case')] }]],
    [[{ type: 'text', value: 'a~~b', marks: ['strike'] }], '~~a`~~`b~~\n', [{ type: 'strikethrough', children: [t('a'), code('~~'), t('b')] }]],
    [[{ type: 'text', value: 'a^b', marks: ['sup'] }], '^a`^`b^\n', [{ type: 'text', value: 'a^b', marks: ['sup'] }]],
    [[{ type: 'text', value: '*', marks: ['strong'] }], '*`*`*\n', [{ type: 'strong', children: [code('*')] }]],
    [[{ type: 'text', value: 'code*', marks: ['code', 'strong'] }], '*`code*`*\n', [{ type: 'strong', children: [code('code*')] }]],
    [[{ type: 'text', value: 'go*', marks: [{ type: 'link', href: 'https://example.com/a' }, 'strong'] }], '*[[https://example.com/a|go*]]*\n', [{ type: 'strong', children: [{ type: 'link', href: 'https://example.com/a', children: [t('go*')] }] }]],
  ];
  for (const [content, page, back] of cases) {
    assert.equal(toVimwiki({ blocks: [{ type: 'paragraph', content }] }), page);
    assert.deepEqual(read(page), back, page);
    assert.equal(validate(fromVimwiki(page).doc).ok, true, page);
  }
  // Written by hand: an image's words and a {{{code}}} run hold the closer; a * after the span still closes.
  assert.deepEqual(read('*see {{a.png|x*}} now*'), [{ type: 'strong', children: [t('see x* now')] }]);
  assert.deepEqual(read('_a {{{b_}}} c_ d'), [{ type: 'em', children: [t('a '), code('b_'), t(' c')] }, t(' d')]);
  // A closer outside the span still closes, and an unclosed ` holds nothing: the * after it closes the mark.
  assert.deepEqual(read('*a* `*`'), [strong('a'), t(' '), code('*')]);
  assert.deepEqual(read('*a ` b*'), [{ type: 'strong', children: [t('a ` b')] }]);
});

test('a | inside `code` or {{{code}}} stays in its cell, so a cell toVimwiki writes with a | reads back whole', () => {
  const code = (value) => ({ type: 'code', value });
  const table = (s) => {
    const { doc } = fromVimwiki(s);
    assert.equal(validate(doc).ok, true, s);
    assert.equal(doc.blocks.length, 1, s);
    return doc.blocks[0];
  };
  // toVimwiki writes a | in a cell's words as `|`: the row keeps its two cells.
  const written = toVimwiki({ blocks: [{ type: 'table', head: [[t('Op')], [t('Means')]], rows: [[[t('a|b')], [t('or')]], [[t('x || y')], [t('')]]] }] });
  assert.equal(written, '| Op | Means |\n|---|---|\n| a`|`b | or |\n| x `||` y |  |\n');
  assert.deepEqual(table(written), { type: 'table', head: [[t('Op')], [t('Means')]], rows: [[[t('a'), code('|'), t('b')], [t('or')]], [[t('x '), code('||'), t(' y')], []]] });
  // Written by hand: pipes in `code` and {{{code}}}, beside a [[link|words]], an {{image|alt}} and an empty cell.
  assert.deepEqual(table('| `x|y|z` | [[Pack|4]] | {{a.png|A map}} | | {{{p|q}}} |\n').rows, [[
    [code('x|y|z')],
    [{ type: 'link', href: './pack.json', children: [t('4')] }],
    [t('A map')],
    [],
    [code('p|q')],
  ]]);
  // An unclosed ` or {{{, or an empty ``, holds nothing: the | after it still parts the cells.
  assert.deepEqual(table('| `a | b |\n').rows, [[[t('`a')], [t('b')]]]);
  assert.deepEqual(table('| {{{a | b |\n').rows, [[[t('{{{a')], [t('b')]]]);
  assert.deepEqual(table('| a `` b | c |\n').rows, [[[t('a `` b')], [t('c')]]]);
});

test('a bare address ends at a `, so `code` written right after it stays code', () => {
  const code = (value) => ({ type: 'code', value });
  const link = (href) => ({ type: 'link', href, children: [t(href)] });
  const read = (s) => {
    const { doc } = fromVimwiki(s);
    assert.equal(validate(doc).ok, true, s);
    return doc.blocks[0];
  };
  const written = toVimwiki({ blocks: [{ type: 'paragraph', content: [t('see https://example.com/a'), code('x')] }] });
  assert.equal(written, 'see https://example.com/a`x`\n');
  assert.deepEqual(read(written).content, [t('see '), link('https://example.com/a'), code('x')]);
  assert.deepEqual(read('go http://a.com/`b` now.').content, [t('go '), link('http://a.com/'), code('b'), t(' now.')]);
  // An unclosed ` after an address stays a character.
  assert.deepEqual(read('go http://a.com/x`y').content, [t('go '), link('http://a.com/x'), t('`y')]);
  assert.deepEqual(read('| http://a.com`q` | r |\n').rows, [[[link('http://a.com'), code('q')], [t('r')]]]);
});

test('a quote\'s last line "— name", which toVimwiki writes for its cite, reads back as that cite', () => {
  const quote = (content, cite) => ({ type: 'blockquote', content, ...(cite ? { cite } : {}) });
  const read = (s) => {
    const { doc } = fromVimwiki(s);
    assert.equal(validate(doc).ok, true, s);
    return doc.blocks;
  };
  // Round trip: one quote, its cite, written and read back whole.
  const written = toVimwiki({ blocks: [quote([t('Leave no trace.')], 'Ranger Ada')] });
  assert.equal(written, '    Leave no trace.\n\n    — Ranger Ada\n');
  assert.deepEqual(read(written), [quote([t('Leave no trace.')], 'Ranger Ada')]);
  // A cite holding markup toVimwiki escapes as `code` reads back as its words; a > quote and more blank lines too.
  const marked = toVimwiki({ blocks: [quote([t('Two lines\nof words')], 'A*B & [co]'), { type: 'paragraph', content: [t('After.')] }] });
  assert.equal(marked, '    Two lines<br>\n    of words\n\n    — A`*`B & `[`co`]`\n\nAfter.\n');
  assert.deepEqual(read(marked), [quote([t('Two lines\nof words')], 'A*B & [co]'), { type: 'paragraph', content: [t('After.')] }]);
  assert.deepEqual(read('> Words.\n\n\n> — Ada\n'), [quote([t('Words.')], 'Ada')]);
  // Not a cite: a "—" line in the quote itself, one with more quoted lines under it, an unquoted one, or a lone dash.
  assert.deepEqual(read('    Words.\n    — Ada\n'), [quote([t('Words. — Ada')])]);
  assert.deepEqual(read('    Words.\n\n    — Ada\n    more\n'), [quote([t('Words.')]), quote([t('— Ada more')])]);
  assert.deepEqual(read('    Words.\n\n— Ada\n'), [quote([t('Words.')]), { type: 'paragraph', content: [t('— Ada')] }]);
  assert.deepEqual(read('    Words.\n\n    —\n'), [quote([t('Words.')]), quote([t('—')])]);
  // Blank lines after a quote, spaces in them or not, with no cite after them, part it from what follows as before.
  assert.deepEqual(read('> a\n    \nx\n'), [quote([t('a')]), { type: 'paragraph', content: [t('x')] }]);
  assert.deepEqual(read('    a\n\n \t\n\n- b\n'), [quote([t('a')]), { type: 'list', ordered: false, items: [[t('b')]] }]);
  assert.deepEqual(read('> a\n\n'), [quote([t('a')])]);
});

test('blank lines after a quote, looked at for a cite, read in linear time', () => {
  for (const input of [
    `> a\n${'\n'.repeat(300_000)}> — b\n`,
    `> a\n${'\n'.repeat(300_000)}x\n`,
    '> a\n\n> — b\n\n'.repeat(30_000),
    '> a\n\n> — b\n> c\n\n'.repeat(30_000),
  ]) {
    const { doc } = underBudget(1000, () => fromVimwiki(input));
    assert.equal(validate(doc).ok, true);
  }
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list indents', `${' '.repeat(60_000)}- top\n${Array.from({ length: 60_000 }, (_, i) => `${' '.repeat(1 + (i % 100))}- word`).join('\n')}`, { budget: 2_000_000 }, 'word'],
    ['100,000 unclosed * runs', `${'*word '.repeat(50_000)}\n\n${'*word\n\n'.repeat(50_000)}`, { budget: 500_000 }, 'word'],
    ['an unclosed {{{ of 1 MB', `{{{\n${'some code here\n'.repeat(70_000)}`, { budget: 500_000 }, 'some code here'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromVimwiki(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ['*a ', '_a ', '~~a ', '^a ', ',,a ', '`a ', '[[a ', '{{a ', '{{{a ', 'http:// ', '|[[', '|`', '|{{{', 'http://a`', '|-', '*a`*', '*[[a*', '_`_', '{{{\n', '- *a\n', 'a:: ', '> *a\n', ':a', '=']) {
    const { doc } = underBudget(1000, () => fromVimwiki(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '=', '= =', '======= x =======', '-', '- [X]', '* [ ]', '|', '|-|', '||', '{{{', '}}}', '[[]]', '[[|]]', '{{}}', '{{|}}', '::', 'a::', ':: b', '::a::', '%title', '%date', '----', '[[#]]', '>', '    ']) {
    assert.equal(validate(fromVimwiki(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
