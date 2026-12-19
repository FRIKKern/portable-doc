// SPDX-License-Identifier: Apache-2.0
// fromMoinMoin: a MoinMoin 1.9 page reads as a doc, its addresses pass safeUrl and safeImageUrl, the
// words of the page stay words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/moinmoin.js';
import { fromMoinMoin } from './moinmoin-import.js';
import { toMoinMoin } from './writers/moinmoin.js';

const t = (value) => ({ type: 'text', value });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);
const plainOf = (b) => strings(b.content).join('');

const PAGE = `#pragma section-numbers off
#format wiki
## a comment
= Field guide =

<<TableOfContents(2)>>

== Set up ==

'''Bold ''and italic'' done''' and [[https://example.com/b|the site]], [[Camp Site]], https://example.com/a.
{{attachment:map.png|The map}}

 * one
  * two
  1. three
 * four

||'''Name'''||'''Count'''||
||beans||<-2>[[Pack|4]]||||

{{{#!python
print("{x}")
}}}

----

__under__ ^up^ ,,down,, \`mono\` {{{inline}}} --(gone)-- <<Include(Other)>> <<Include(Again)>>
`;

test('a MoinMoin page reads as a title, a toc, headings, marks, links, an image, nested lists, a table, code and a divider', () => {
  const { doc, notices } = fromMoinMoin(PAGE);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['toc', 'heading', 'paragraph', 'image', 'list', 'table', 'code', 'divider', 'paragraph']);
  const [toc, heading, para, image, list, table, code, , marks] = doc.blocks;
  assert.deepEqual(toc, { type: 'toc', depth: 2 });
  assert.deepEqual(heading, { type: 'heading', level: 2, content: [t('Set up')] });
  assert.deepEqual(para.content, [
    { type: 'strong', children: [t('Bold '), { type: 'em', children: [t('and italic')] }, t(' done')] },
    t(' and '),
    { type: 'link', href: 'https://example.com/b', children: [t('the site')] },
    t(', '),
    { type: 'link', href: './camp-site.json', children: [t('Camp Site')] },
    t(', '),
    { type: 'link', href: 'https://example.com/a', children: [t('https://example.com/a')] },
    t('.'),
  ]);
  assert.deepEqual(image, { type: 'image', src: 'map.png', alt: 'The map' });
  assert.equal(list.ordered, false);
  assert.deepEqual(list.items.map((i) => (Array.isArray(i) ? i : i.content)), [[t('one')], [t('four')]]);
  assert.deepEqual(list.items[0].children.map((l) => [l.ordered, l.items]), [[false, [[t('two')]]], [true, [[t('three')]]]]);
  assert.deepEqual(table, { type: 'table', rows: [[[{ type: 'strong', children: [t('Name')] }], [{ type: 'strong', children: [t('Count')] }]], [[t('beans')], [{ type: 'link', href: './pack.json', children: [t('4')] }]]] });
  assert.deepEqual(code, { type: 'code', value: 'print("{x}")', lang: 'python' });
  assert.deepEqual(marks.content.filter((n) => n.type !== 'text' || n.marks), [
    { type: 'underline', children: [t('under')] },
    { type: 'text', value: 'up', marks: ['sup'] },
    { type: 'text', value: 'down', marks: ['sub'] },
    { type: 'code', value: 'mono' },
    { type: 'code', value: 'inline' },
    { type: 'strikethrough', children: [t('gone')] },
  ]);
  assert.ok(plainOf(marks).endsWith('Include Other Include Again'), 'a macro keeps its words');
  assert.equal(JSON.stringify(doc).includes('pragma'), false, '#pragma, #format and ## lines are left out');
  assert.equal(JSON.stringify(doc).includes('comment'), false);
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.kind, n.count]), [
    ['moin_table_markup_dropped', 'moinmoin', undefined, 2],
    ['markup_kept_as_text', 'moinmoin', 'Include', 2],
  ]);
});

test('an unsafe address, or a page or image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromMoinMoin('[[javascript:alert(1)|bad]] [[attachment:../secret.pdf|up]] {{attachment:../x.png|out}} {{/etc/x.png|root}} {{javascript:x.png|js}}\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(plainOf(doc.blocks[0]), 'bad up out root js');
});

test('{ } < > in the page stay text, as written', () => {
  const { doc } = fromMoinMoin("= <b>{x}</b> =\n\nA { brace } and <script>alert(1)</script> and '''<i>'''.\n\n||<x>||{y}||\n");
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, '<b>{x}</b>');
  assert.deepEqual(doc.blocks[0].content, [t('A { brace } and <script>alert(1)</script> and '), { type: 'strong', children: [t('<i>')] }, t('.')]);
  assert.ok(strings(doc.blocks[1]).includes('{y}'));
});

test('a ! before a CamelCase word is its escape and is left out; any other ! stays', () => {
  const { doc } = fromMoinMoin('See !WikiWord, !!FieldGuide, x!WikiWord; ! !Camel !lowerCase a!b [[Camp Site|!CampSite]]\n');
  const [words, campSite] = doc.blocks[0].content;
  assert.equal(words.value, 'See WikiWord, !FieldGuide, x!WikiWord; ! !Camel !lowerCase a!b ');
  assert.deepEqual(campSite, { type: 'link', href: './camp-site.json', children: [t('CampSite')] });
  assert.deepEqual(fromMoinMoin('`!WikiWord` {{{!WikiWord}}}\n').doc.blocks[0].content.map((n) => n.value), ['!WikiWord', ' ', '!WikiWord']);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['paragraph', 'list']);
  assert.deepEqual(format.ends, ['moin']);
});

test('an ordered list toMoinMoin writes from a start other than 1 reads back from that start', () => {
  const list = (start, ...words) => ({ type: 'list', ordered: true, ...(start === undefined ? {} : { start }), items: words.map((w) => [t(w)]) });
  const blocks = [
    list(3, 'three', 'four'),
    { type: 'paragraph', content: [t('Between')] },
    list(0, 'zero'),
    { type: 'paragraph', content: [t('And')] },
    list(Number.MAX_SAFE_INTEGER, 'last'),
    { type: 'paragraph', content: [t('Then')] },
    list(undefined, 'one', 'two'),
    { type: 'list', items: [{ content: [t('steps')], children: [list(7, 'seven', 'eight')] }] },
  ];
  const moin = toMoinMoin({ blocks });
  assert.equal(moin, ' 1.#3 three\n 1. four\n\nBetween\n\n 1.#0 zero\n\nAnd\n\n 1.#9007199254740991 last\n\nThen\n\n 1. one\n 1. two\n\n * steps\n  1.#7 seven\n  1. eight\n');
  const { doc, notices } = fromMoinMoin(moin);
  assert.deepEqual(notices, []);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks, [
    { type: 'list', ordered: true, start: 3, items: [[t('three')], [t('four')]] },
    { type: 'paragraph', content: [t('Between')] },
    { type: 'list', ordered: true, start: 0, items: [[t('zero')]] },
    { type: 'paragraph', content: [t('And')] },
    { type: 'list', ordered: true, start: Number.MAX_SAFE_INTEGER, items: [[t('last')]] },
    { type: 'paragraph', content: [t('Then')] },
    { type: 'list', ordered: true, items: [[t('one')], [t('two')]] },
    { type: 'list', ordered: false, items: [{ content: [t('steps')], children: [{ type: 'list', ordered: true, start: 7, items: [[t('seven')], [t('eight')]] }] }] },
  ]);
});

test('#n starts only the list its item opens: #1, a later item\'s #n, a bullet\'s and one past a safe integer start none', () => {
  const { doc } = fromMoinMoin(' 1.#1 a\n 1.#5 b\n\n *#4 c\n\n a.#2 d\n\n 1.#9007199254740993 e\n');
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks, [
    { type: 'list', ordered: true, items: [[t('a')], [t('b')]] },
    { type: 'list', ordered: false, items: [[t('c')]] },
    { type: 'list', ordered: true, start: 2, items: [[t('d')]] },
    { type: 'list', ordered: true, items: [[t('e')]] },
  ]);
});

test("two bold or two italic runs side by side, which toMoinMoin writes as '''a''''''b''', read back as two runs", () => {
  const m = (value, ...marks) => ({ type: 'text', value, marks });
  const para = (...content) => ({ blocks: [{ type: 'paragraph', content }] });
  const strong = (value) => ({ type: 'strong', children: [t(value)] });
  const em = (value) => ({ type: 'em', children: [t(value)] });
  const cases = [
    [para(m('a', 'strong'), m('b', 'strong')), "'''a''''''b'''\n", [strong('a'), strong('b')]],
    [para(m('a', 'em'), m('b', 'em')), "''a''''b''\n", [em('a'), em('b')]],
    [para(t('x '), m('one', 'strong'), m('two', 'strong'), m('three', 'strong'), t(' y')), "x '''one''''''two''''''three''' y\n", [t('x '), strong('one'), strong('two'), strong('three'), t(' y')]],
  ];
  for (const [doc, moin, content] of cases) {
    assert.equal(toMoinMoin(doc), moin);
    const back = fromMoinMoin(moin);
    assert.deepEqual(back.notices, []);
    assert.equal(validate(back.doc).ok, true);
    assert.deepEqual(back.doc.blocks, [{ type: 'paragraph', content }], moin);
  }
  // A run of exactly that many ' or twice that many closes: four after ''' are still words.
  assert.deepEqual(fromMoinMoin("'''a''''b'''\n").doc.blocks[0].content, [strong("a''''b")]);
  // 300 kB of runs side by side reads in under 1 s, each run its own.
  for (const unit of ["'''a'''", "''a''"]) {
    const { doc } = underBudget(1000, () => fromMoinMoin(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
    assert.ok(doc.blocks[0].content.length > 30_000, unit);
  }
});

test("a bold beside an italic, which toMoinMoin writes as '''a'''''b'' or ''a'''''b''', reads back as the bold and the italic", () => {
  const para = (...content) => ({ blocks: [{ type: 'paragraph', content }] });
  const strong = (...children) => ({ type: 'strong', children });
  const em = (...children) => ({ type: 'em', children });
  const both = (value) => strong(em(t(value)));
  const cases = [
    [[strong(t('a')), em(t('b'))], "'''a'''''b''\n"],
    [[em(t('a')), strong(t('b'))], "''a'''''b'''\n"],
    [[t('x '), strong(t('a')), em(t('b')), t(' y')], "x '''a'''''b'' y\n"],
    [[strong(t('a')), em(t('b')), strong(t('c'))], "'''a'''''b'''''c'''\n"],
    [[strong(t('a')), both('b')], "'''a''''''''b'''''\n"],
    [[strong(t('😀')), em(t('😀'))], "'''😀'''''😀''\n"],
  ];
  for (const [content, moin] of cases) {
    assert.equal(toMoinMoin(para(...content)), moin);
    const back = fromMoinMoin(moin);
    assert.deepEqual(back.notices, []);
    assert.equal(validate(back.doc).ok, true);
    assert.deepEqual(back.doc.blocks, [{ type: 'paragraph', content }], moin);
  }
  // A bold and the bold italic after it, and an italic and the bold italic after it, read with the same marks.
  assert.deepEqual(fromMoinMoin("'''''a''''''''b'''\n").doc.blocks[0].content, [both('a'), strong(t('b'))]);
  assert.deepEqual(fromMoinMoin("''a'''''''b'''''\n").doc.blocks[0].content, [em(t('a')), both('b')]);
  // An italic whose opener is never closed after the bold stays words.
  assert.deepEqual(fromMoinMoin("'''a'''''b\n").doc.blocks[0].content, [strong(t('a')), t("''b")]);
  // 300 kB of bold and italic side by side reads in under 1 s, each run its own.
  for (const unit of ["'''a'''''b''", "''a'''''b'''"]) {
    const { doc } = underBudget(1000, () => fromMoinMoin(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
    assert.ok(doc.blocks[0].content.length > 40_000, unit);
  }
});

test("a mark's closer inside a link's [[ ]] ends no mark, so a bold or italic link whose words are bold italic reads back whole", () => {
  const para = (...content) => ({ blocks: [{ type: 'paragraph', content }] });
  const strong = (...children) => ({ type: 'strong', children });
  const em = (...children) => ({ type: 'em', children });
  const link = (href, ...children) => ({ type: 'link', href, children });
  const both = (value) => strong(em(t(value)));
  // As toMoinMoin writes them.
  const cases = [
    [[strong(link('https://e.com', both('b')))], "'''[[https://e.com|'''''b''''']]'''\n"],
    [[em(link('https://e.com', both('b')))], "''[[https://e.com|'''''b''''']]''\n"],
    [[strong(link('https://e.com', strong(t('b')))), em(t('c'))], "'''[[https://e.com|'''b''']]'''''c''\n"],
    [[strong(t('a')), em(link('https://e.com', t('l')))], "'''a'''''[[https://e.com|l]]''\n"],
    [[strong(t('a '), { type: 'code', value: "'''''" }, t(' b'))], "'''a `'''''` b'''\n"],
  ];
  for (const [content, moin] of cases) {
    assert.equal(toMoinMoin(para(...content)), moin);
    const back = fromMoinMoin(moin);
    assert.deepEqual(back.notices, []);
    assert.equal(validate(back.doc).ok, true);
    assert.deepEqual(back.doc.blocks, [{ type: 'paragraph', content }], moin);
  }
  // A link to another page of the wiki, in a bold or an italic.
  const page = [link('./page.json', both('b'))];
  assert.deepEqual(fromMoinMoin("'''[[page|'''''b''''']]'''\n").doc.blocks[0].content, [strong(...page)]);
  assert.deepEqual(fromMoinMoin("''[[page|'''''b''''']]''\n").doc.blocks[0].content, [em(...page)]);
  // 300 kB of bold links with bold italic words reads in under 1 s, each link its own.
  const unit = "'''[[page|'''''b''''']]''' ";
  const { doc } = underBudget(1000, () => fromMoinMoin(unit.repeat(Math.ceil(300_000 / unit.length))));
  assert.equal(validate(doc).ok, true);
  assert.ok(doc.blocks[0].content.length > 10_000);
});

test("a mark's closer inside ` ` or {{{ }}} code ends no mark, so an italic or bold toMoinMoin writes around code holding its '' or ''' reads back whole", () => {
  const code = (value) => ({ type: 'code', value });
  const para = (...content) => [{ type: 'paragraph', content }];
  for (const [type, close] of [['em', "''"], ['strong', "'''"]]) {
    // Code with no ` goes in ` `; code holding a ` goes in {{{ }}}.
    for (const value of [`b${close}c`, `{b${close}`, close, `\`b${close}c`, `b${close}\``]) {
      const blocks = para({ type, children: [t('a '), code(value), t(' d')] });
      const moin = toMoinMoin({ blocks });
      const back = fromMoinMoin(moin);
      assert.deepEqual(back.notices, [], moin);
      assert.equal(validate(back.doc).ok, true, moin);
      assert.deepEqual(back.doc.blocks, blocks, moin);
    }
  }
  const read = (moin) => fromMoinMoin(moin).doc.blocks[0].content;
  const mark = (type, ...children) => ({ type, children });
  assert.deepEqual(read("''a {{{b''c}}} d''"), [mark('em', t('a '), code("b''c"), t(' d'))]);
  assert.deepEqual(read("'''''a `b'''''c` d'''''"), [mark('strong', mark('em', t('a '), code("b'''''c"), t(' d')))]);
  assert.deepEqual(read('__a {{{b__c}}} d__'), [mark('underline', t('a '), code('b__c'), t(' d'))]);
  assert.deepEqual(read('--(a `b)--c` d)--'), [mark('strikethrough', t('a '), code('b)--c'), t(' d'))]);
  assert.deepEqual(read('^a `b^` c^'), [{ type: 'text', value: 'a b^ c', marks: ['sup'] }]);
  // Code before or after a mark, or in a link's words, still lets the mark close where it did.
  assert.deepEqual(read("x `a ''b` ''c''"), [t('x '), code("a ''b"), t(' '), mark('em', t('c'))]);
  assert.deepEqual(read("''a''x`''`"), [mark('em', t('a')), t('x'), code("''")]);
  assert.deepEqual(read("''[[https://e.com/|`a]]'' b `c`"), [mark('em', { type: 'link', href: 'https://e.com/', children: [t('`a')] }), t(' b '), code('c')]);
  // Code in a link's words, and an address that a mark's closer ends, read as toMoinMoin writes them.
  const link = (href, ...children) => ({ type: 'link', href, children });
  // [what toMoinMoin is given, what it writes, what reads back]: an address in the words reads back as its link.
  const round = [
    [[mark('em', t('a '), link('https://e.com/', code("b''c")), t(' d'))], "''a [[https://e.com/|`b''c`]] d''\n"],
    [[mark('underline', t('https://e.com/x')), code('a b'), t(' '), mark('em', t('c')), t(' '), code('d')], "__https://e.com/x__`a b` ''c'' `d`\n", [mark('underline', link('https://e.com/x', t('https://e.com/x'))), code('a b'), t(' '), mark('em', t('c')), t(' '), code('d')]],
    [[mark('em', t('go http://e.com/`a')), t(' and '), code('b')], "''go http://e.com/`a'' and `b`\n", [mark('em', t('go '), link('http://e.com/`a', t('http://e.com/`a'))), t(' and '), code('b')]],
  ];
  for (const [given, moin, back = given] of round) {
    assert.equal(toMoinMoin({ blocks: para(...given) }), moin);
    assert.deepEqual(fromMoinMoin(moin).doc.blocks, para(...back), moin);
  }
  assert.deepEqual(read("''a [[u|x]] `b''c` d''"), [mark('em', t('a '), link('./u.json', t('x')), t(' '), code("b''c"), t(' d'))]);
  assert.deepEqual(read("''a {{https://e.com/i.png|`b''c`}} d''"), [mark('em', t("a b''c d"))]);
  // A mark whose only closer is in code stays words, and the code reads as code.
  assert.deepEqual(read("''a `b''`"), [t("''a "), code("b''")]);
  // 300 kB of marks and code side by side, or of unclosed code with marks, reads in under 1 s.
  for (const unit of ["''a `b''c` d'' ", "''a {{{b''c}}} '' ", "`''a ", "{{{''a ", "''`a ", "''{{{a ", '[[`a ', "''[[a `b ''", "''[[u|`b''c`]] ", '[[a|`b ', '[[a|b|`c ', "__http://a__`b ''c'' ", 'http://a__', 'http://a__http://b,,`c ', "''http://a.b/`c '' "]) {
    const { doc } = underBudget(1000, () => fromMoinMoin(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('100,000 started lists and a #n of 300,000 digits read in under 1 s', () => {
  const many = Array.from({ length: 100_000 }, (_, i) => ` 1.#${i + 2} w\n\n`).join('');
  const { doc } = underBudget(1000, () => fromMoinMoin(many));
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.blocks.length, 100_000);
  assert.deepEqual(doc.blocks.at(-1), { type: 'list', ordered: true, start: 100_001, items: [[t('w')]] });
  const long = underBudget(1000, () => fromMoinMoin(` 1.#${'9'.repeat(300_000)} w\n\n 1.#${'9'.repeat(300_000)}x\n`)).doc;
  assert.equal(validate(long).ok, true);
  assert.deepEqual(long.blocks.map((b) => b.type), ['list', 'paragraph']);
  assert.deepEqual(long.blocks[0], { type: 'list', ordered: true, items: [[t('w')]] });
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list indents', `${' '.repeat(60_000)}* top\n${Array.from({ length: 60_000 }, (_, i) => `${' '.repeat(1 + (i % 100))}* word`).join('\n')}`, { budget: 2_000_000 }, 'word'],
    ["100,000 unclosed ''' runs", `${"'''word ".repeat(50_000)}\n\n${"'''word\n\n".repeat(50_000)}`, { budget: 500_000 }, 'word'],
    ['an unclosed {{{ of 1 MB', `{{{\n${'some code here\n'.repeat(70_000)}`, { budget: 500_000 }, 'some code here'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromMoinMoin(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ["''a ", "'''a ", '[[a ', '{{a ', '{{{a ', '<<a ', '^a ', '`a ', '--(a ', 'http:// ', '||[[', '||{{{', '{{{\n', ' * __a\n', "'", '!', '!AbCd', '!Ab', '[[a|http://b/!AbCd__ ', '_http://b/!AbCd ', '__http://b/__']) {
    const { doc } = underBudget(1000, () => fromMoinMoin(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '=', '= =', '====== x ======', ' *', ' 1.', '||', '||||', '{{{', '}}}', '[[]]', '[[|]]', '{{}}', '{{|}}', '<<>>', '<<TableOfContents(9)>>', '----', "''", "'''''", 'http://', '[[#]]', '#', '##']) {
    assert.equal(validate(fromMoinMoin(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
