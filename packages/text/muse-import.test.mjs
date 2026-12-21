// SPDX-License-Identifier: Apache-2.0
// fromMuse: an Emacs Muse text reads as a doc, its addresses pass safeUrl and safeImageUrl, the words of
// the text stay words, <lisp> is never run, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/muse.js';
import { fromMuse } from './muse-import.js';
import { toMuse } from './writers/muse.js';

const t = (value) => ({ type: 'text', value });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const TEXT = `#title Field guide
#author Ada Example
#date 2026-12-05
#lang en
#pubdate 2026

* Set up

*em* **strong** ***both*** _under_ =mono= and [[https://example.com/b][the site]], [[Camp Site]], https://example.com/a.
[[map.png][The map]]

 - one
   - two
   1. three
 - four

water :: a clear drink
bread :: baked

 Name  || Count
 beans |  4
|+ Stores +|

<example>
a <b> {c}
</example>

<src lang="python">
print("{x}")
</src>

<quote>
Go *slowly*.
</quote>

<lisp>(delete-file "x")</lisp>

<center>Middle</center> and <center>again</center>

Footnoted[2] text.

[2] The note.

----
`;

test('a Muse text reads as meta, headings, marks, links, an image, nested lists, terms, a captioned table, code, a quote, a note and a divider', () => {
  const { doc, notices } = fromMuse(TEXT);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.meta, { author: 'Ada Example', date: '2026-12-05', lang: 'en' });
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'image', 'list', 'list', 'figure', 'code', 'code', 'blockquote', 'paragraph', 'paragraph', 'paragraph', 'divider', 'footnote']);
  const [heading, para, image, list, terms, figure, example, src, quote, lisp, center, noted, , footnote] = doc.blocks;
  assert.deepEqual(heading, { type: 'heading', level: 1, content: [t('Set up')] });
  assert.deepEqual(para.content, [
    { type: 'em', children: [t('em')] },
    t(' '),
    { type: 'strong', children: [t('strong')] },
    t(' '),
    { type: 'strong', children: [{ type: 'em', children: [t('both')] }] },
    t(' '),
    { type: 'underline', children: [t('under')] },
    t(' '),
    { type: 'code', value: 'mono' },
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
  assert.deepEqual(terms.items, [
    [{ type: 'strong', children: [t('water')] }, t(': a clear drink')],
    [{ type: 'strong', children: [t('bread')] }, t(': baked')],
  ]);
  assert.deepEqual(figure, { type: 'figure', caption: 'Stores', child: { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [t('4')]]] } });
  assert.deepEqual(example, { type: 'code', value: 'a <b> {c}' });
  assert.deepEqual(src, { type: 'code', value: 'print("{x}")', lang: 'python' });
  assert.deepEqual(quote, { type: 'blockquote', content: [t('Go '), { type: 'em', children: [t('slowly')] }, t('.')] });
  assert.deepEqual(lisp, { type: 'paragraph', content: [t('(delete-file "x")')] }, '<lisp> stays plain text');
  assert.deepEqual(center.content, [t('Middle and again')]);
  assert.deepEqual(noted.content, [t('Footnoted[1] text.')], 'the marker follows its note');
  assert.deepEqual(footnote, { type: 'footnote', notes: [{ text: 'The note.' }] });
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.kind, n.count]), [
    ['muse_directive_dropped', 'muse', '#pubdate', 1],
    ['markup_kept_as_text', 'muse', '<center>', 4],
  ]);
});

test('an unsafe address, or a page or image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromMuse('[[javascript:alert(1)][bad]] [[../secret.pdf][up]] [[../x.png][out]] [[/etc/x.png][root]] [[data:x.png][data]]\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(strings(doc.blocks[0]).join(''), 'bad up out root data');
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = fromMuse('#title <b>{x}</b>\n\n* A <script>{y}</script>\n\nA { brace } and <i>a < b > c</i> and **<u>**.\n\n {z} || <w>\n');
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, '<b>{x}</b>');
  assert.deepEqual(doc.blocks[0].content, [t('A <script>{y}</script>')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <i>a < b > c</i> and '), { type: 'strong', children: [t('<u>')] }, t('.')]);
  assert.deepEqual(doc.blocks[2].rows, [[[t('{z}')], [t('<w>')]]]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
  assert.deepEqual(format.ends, ['muse']);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list indents', `${' '.repeat(60_000)}- top\n${Array.from({ length: 60_000 }, (_, i) => `${' '.repeat(1 + (i % 100))}- word`).join('\n')}`, { budget: 2_000_000 }, 'word'],
    ['100,000 unclosed * runs', `${'*word '.repeat(50_000)}\n\n${'*word\n\n'.repeat(50_000)}`, { budget: 500_000 }, 'word'],
    ['an unclosed <example> of 1 MB', `<example>\n${'some code here\n'.repeat(70_000)}`, { budget: 500_000 }, 'some code here'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromMuse(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ['*a ', '**a ', '_a ', '=a ', '[[a ', '<code>a ', '<example>\n', 'http:// ', 'a :: ', 'a | ', ' - *a\n', '*']) {
    const { doc } = underBudget(1000, () => fromMuse(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '*', '* ', '****** x', ' -', ' 1.', '||', 'a || ', '|+ +|', '<example>', '</example>', '<src>', '[[]]', '[[][]]', 'http://', '#', '#title', '[1]', ':: x', 'a ::', '----']) {
    assert.equal(validate(fromMuse(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});

test('<code> keeps its words as written, and code runs side by side read as one run', () => {
  const { doc } = fromMuse('Use <code>a<verbatim>=</verbatim>*b*</code> and <code>x<</code><code>/p></code>=!= here.\n');
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('Use '), { type: 'code', value: 'a<verbatim>=</verbatim>*b*' }, t(' and '), { type: 'code', value: 'x</p>!' }, t(' here.')] }]);
});

test('no mark closes inside a <code>, <verbatim>, <literal> or <lisp> run', () => {
  const { doc } = fromMuse('**<code>a**b</code>** *<verbatim>c*d</verbatim>* _<literal>e_f</literal>_ and *x* <code>*</code>\n');
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [
    { type: 'strong', children: [{ type: 'code', value: 'a**b' }] }, t(' '),
    { type: 'em', children: [t('c*d')] }, t(' '),
    { type: 'underline', children: [t('e_f')] }, t(' and '),
    { type: 'em', children: [t('x')] }, t(' '), { type: 'code', value: '*' },
  ] }]);
});

test("a ]] that <verbatim> holds in a link's words or an image's alt is words, so toMuse's links and images read back whole", () => {
  const link = (words) => ({ type: 'link', href: 'https://example.com/w', children: [t(words)] });
  const blocks = [
    { type: 'paragraph', content: [t('See '), link('the [[Wiki]] syntax'), t(' now.')] },
    { type: 'paragraph', content: [link('a]]b')] },
    { type: 'image', src: 'maps/ridge.png', alt: 'x]]y' },
  ];
  const muse = toMuse({ blocks });
  assert.ok(muse.includes('[[https://example.com/w][the <verbatim>[[</verbatim>Wiki<verbatim>]]</verbatim> syntax]]'), muse);
  const { doc } = fromMuse(muse);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks, blocks);
  // Unclosed [[ with a held ]] after each: the closer is searched for once, past every <verbatim>.
  const n = Math.ceil(300_000 / '[[a <verbatim>]]</verbatim> '.length);
  const read = underBudget(1000, () => fromMuse('[[a <verbatim>]]</verbatim> '.repeat(n)));
  assert.deepEqual(read.doc.blocks, [{ type: 'paragraph', content: [t('[[a ]] '.repeat(n).trimEnd())] }]);
});

test('a quote\'s last paragraph "— name", which toMuse writes for its cite, reads back as that cite', () => {
  const blocks = [
    { type: 'blockquote', content: [t('Go '), { type: 'em', children: [t('slowly')] }, t('.')], cite: 'Ada *Example*' },
    { type: 'blockquote', content: [t('— not a cite, the only paragraph')] },
  ];
  const muse = toMuse({ blocks });
  assert.ok(muse.includes('<quote>\nGo *slowly*.\n\n— Ada <verbatim>*</verbatim>Example<verbatim>*</verbatim>\n</quote>'), muse);
  const { doc } = fromMuse(muse);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks, blocks);
  // Words, then a — line not a paragraph of its own: all words, no cite.
  assert.deepEqual(fromMuse('<quote>\nGo.\n— Ada\n</quote>\n').doc.blocks, [{ type: 'blockquote', content: [t('Go. — Ada')] }]);
  // A last paragraph that is no cite is read once: its notices count once, as for any quote.
  const center = (s) => fromMuse(s).notices.filter((n) => n.kind === '<center>').map((n) => n.count);
  assert.deepEqual(center('<quote>\nA\n\nB <center>x</center>\n</quote>\n'), [2]);
  assert.deepEqual(center('<quote>\nA\n\n— *B* <center>x</center>\n</quote>\n'), [2]);
  assert.deepEqual(center('<quote>\nA\n\n— B <center>x</center>\n</quote>\n'), [2]);
  // A trial read that runs out of budget is undone: its words, unread, are no cite.
  assert.deepEqual(fromMuse('<quote>\nA\n\n— *B*\n</quote>\n', { budget: 62 }), { doc: { blocks: [{ type: 'blockquote', content: [t('A — *B*')] }] }, notices: [] });
  // Many paragraphs, many spaces: read in linear time.
  const n = 60_000;
  const read = underBudget(1000, () => fromMuse(`<quote>\n${'a\n \t\n'.repeat(n)}${' '.repeat(n)}\n\n— Ada\n</quote>\n`));
  assert.equal(read.doc.blocks[0].cite, 'Ada');
});

test("an ordered list starts at its first item's number, so the start toMuse writes reads back", () => {
  const blocks = [
    { type: 'list', ordered: true, start: 3, items: [[t('three')], { content: [t('four')], children: [{ type: 'list', ordered: true, start: 7, items: [[t('seven')], [t('eight')]] }] }] },
    { type: 'paragraph', content: [t('then')] },
    { type: 'list', ordered: true, items: [[t('one')], [t('two')]] },
  ];
  const muse = toMuse({ blocks });
  assert.ok(muse.startsWith(' 3. three\n 4. four\n    7. seven\n'), muse);
  const { doc } = fromMuse(muse);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks, blocks);
  // A bullet list has no start; a number past what a doc holds exactly starts nowhere.
  assert.deepEqual(fromMuse(' - a\n 5. b\n').doc.blocks, [
    { type: 'list', ordered: false, items: [[t('a')]] },
    { type: 'list', ordered: true, start: 5, items: [[t('b')]] },
  ]);
  assert.deepEqual(fromMuse(' 99999999999999999999. a\n').doc.blocks, [{ type: 'list', ordered: true, items: [[t('a')]] }]);
  // A marker of 300,000 digits is read once.
  const read = underBudget(1000, () => fromMuse(` ${'9'.repeat(300_000)}. a\n`));
  assert.deepEqual(read.doc.blocks, [{ type: 'list', ordered: true, items: [[t('a')]] }]);
});
