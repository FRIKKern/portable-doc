// SPDX-License-Identifier: Apache-2.0
// fromRdoc: RDoc markup reads as a doc, its addresses pass safeUrl and safeImageUrl, directives are never
// followed, the words of the file stay words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/rdoc.js';
import { fromRdoc } from './rdoc-import.js';
import { toRdoc } from './writers/rdoc.js';

const t = (value) => ({ type: 'text', value });
const strong = (value) => ({ type: 'strong', children: [t(value)] });
const em = (value) => ({ type: 'em', children: [t(value)] });
const code = (value) => ({ type: 'code', value });
const link = (href, value) => ({ type: 'link', href, children: [t(value)] });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const FILE = `= Field guide

== Set up

*Bold* _italic_ +code+ and <b>more bold</b> <i>more italic</i> <em>stressed words</em> <tt>tt code</tt> <code>a code</code> in snake_case_words.
See {the map}[https://example.com/map], Ruby[https://ruby-lang.org], https://example.com/a. and link:doc/setup.rdoc here.
http://example.com/logo.png

* one
  - inner
    1. first
    a. lettered
* two

[tent] a shelter
  that stands
[stove] cooks
  pot:: a vessel
  pan:: flat

    def pack
      bag << "tent"
    end

---
:include: other.rdoc
:call-seq:
  pack(bag) -> bag
:include: more.rdoc
\\*not bold* and \\{x}[rdoc-ref:Foo]
`;

test('an RDoc file reads as headings, both forms of every mark, nested lists, both label forms, code, a divider and each link form', () => {
  const { doc, notices } = fromRdoc(FILE);
  assert.equal(validate(doc).ok, true, JSON.stringify(validate(doc)));
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'heading', 'paragraph', 'image', 'list', 'list', 'code', 'divider', 'paragraph', 'paragraph', 'code', 'paragraph', 'paragraph']);
  const [h1, h2, para, image, bullets, labels, verbatim, , include, callSeq, signature, include2, escaped] = doc.blocks;
  assert.deepEqual(h1, { type: 'heading', level: 1, content: [t('Field guide')] });
  assert.equal(h2.level, 2);
  assert.deepEqual(para.content, [
    strong('Bold'), t(' '), em('italic'), t(' '), code('code'), t(' and '),
    strong('more bold'), t(' '), em('more italic'), t(' '), em('stressed words'), t(' '), code('tt code'), t(' '), code('a code'),
    t(' in snake_case_words. See '), link('https://example.com/map', 'the map'), t(', '), link('https://ruby-lang.org', 'Ruby'),
    t(', '), link('https://example.com/a', 'https://example.com/a'), t('. and '), link('./doc/setup.rdoc', 'doc/setup.rdoc'), t(' here.'),
  ]);
  assert.deepEqual(image, { type: 'image', src: 'http://example.com/logo.png' });
  assert.deepEqual(bullets, {
    type: 'list', ordered: false,
    items: [
      { content: [t('one')], children: [{ type: 'list', ordered: false, items: [{ content: [t('inner')], children: [{ type: 'list', ordered: true, items: [[t('first')], [t('lettered')]] }] }] }] },
      [t('two')],
    ],
  });
  assert.deepEqual(labels, {
    type: 'list', ordered: false,
    items: [
      [strong('tent'), t(': a shelter that stands')],
      { content: [strong('stove'), t(': cooks')], children: [{ type: 'list', ordered: false, items: [[strong('pot'), t(': a vessel')], [strong('pan'), t(': flat')]] }] },
    ],
  });
  assert.deepEqual(verbatim, { type: 'code', value: 'def pack\n  bag << "tent"\nend' });
  assert.deepEqual(include.content, [t(':include: other.rdoc')]);
  assert.deepEqual(callSeq.content, [t(':call-seq:')]);
  assert.deepEqual(signature, { type: 'code', value: 'pack(bag) -> bag' });
  assert.deepEqual(include2.content, [t(':include: more.rdoc')]);
  assert.deepEqual(escaped.content, [t('*not bold* and {x}[rdoc-ref:Foo]')]);
  assert.deepEqual(notices.map(({ code, kind, count, line, path }) => ({ code, kind, count, line, path })), [
    { code: 'markup_kept_as_text', kind: 'include', count: 2, line: 26, path: '/blocks/8' },
    { code: 'markup_kept_as_text', kind: 'call-seq', count: 1, line: 27, path: '/blocks/9' },
  ]);
});

test('an :include: line gives one notice and reads no file', async () => {
  const fs = await import('node:fs');
  const seen = [];
  const read = fs.readFileSync;
  fs.default.readFileSync = (...a) => (seen.push(a[0]), read(...a));
  try {
    const { doc, notices } = fromRdoc(':include: /etc/passwd\n');
    assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t(':include: /etc/passwd')] }]);
    assert.equal(notices.length, 1);
    assert.equal(notices[0].kind, 'include');
  } finally {
    fs.default.readFileSync = read;
  }
  assert.deepEqual(seen, []);
});

test('an unsafe address, or a link: path out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromRdoc('{bad}[javascript:alert(1)] evil[javascript:x] link:../secret link:/etc/passwd link:../x.png array[0]\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.deepEqual(doc.blocks[0].content, [t('bad evil link:../secret link:/etc/passwd link:../x.png array[0]')]);
});

test('{ } < > in the file stay text, as written', () => {
  const { doc } = fromRdoc('= <i>{h}</i\n\nA { brace } and <script>alert(1)</script> and <b>{x} <y></b>.\n\n* <x> {y}\n');
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks[0].content, [t('<i>{h}</i')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <script>alert(1)</script> and '), { type: 'strong', children: [t('{x} <y>')] }, t('.')]);
  assert.deepEqual(doc.blocks[2].items, [[t('<x> {y}')]]);
});

test('a \\ before a mark in <tt> or <code> goes, as toRdoc writes it; a \\ before a word stays', () => {
  const { doc } = fromRdoc('<tt>a \\+ b \\<c\\> \\\\d</tt> <code>x\\:\\:y \\link:z \\*w\\*</code> <tt>C:\\path\\ to \\n</tt> <tt>end \\</tt> <tt>go \\link\\:\\:x</tt>\n');
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks[0].content, [code('a + b <c> \\d'), t(' '), code('x::y link:z *w*'), t(' '), code('C:\\path\\ to \\n'), t(' '), code('end \\'), t(' '), code('go link::x')]);
});

test('a word toRdoc escapes before a colon keeps the rest of its line unescaped, so key_name:<value> reads back as written', () => {
  // toRdoc's esc puts a \ before _ and before link:, so the word that follows reads as an escaped word; the
  // \ it put before each mark after the word's colon goes too.
  for (const words of ['Set key_name:<value> now', 'see link:my_file today', 'run my_task:[all] first', 'a _b:*c* d', 'ruby_version:{3.2}', 'see_also:Foo::Bar', 'a_b:link:x', 'a_b:\\c']) {
    const rdoc = toRdoc({ blocks: [{ type: 'paragraph', content: [t(words)] }] });
    const { doc } = fromRdoc(rdoc);
    assert.equal(validate(doc).ok, true, words);
    assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t(words)] }], `${words} as ${JSON.stringify(rdoc)}`);
  }
  assert.deepEqual(fromRdoc('Set key\\_name:\\<value\\> now\n').doc.blocks[0].content, [t('Set key_name:<value> now')]);
  // A \ before a letter after the colon stays: \Foo::Bar, \C:\path and \http://x\y read as written.
  assert.deepEqual(fromRdoc('\\Foo::Bar \\C:\\path \\http://x\\y\n').doc.blocks[0].content, [t('Foo::Bar C:\\path http://x\\y')]);
  // One escaped word 300 kB long, every character after its colon escaped, reads in under 1 s.
  const long = `\\a:${'\\<'.repeat(100_000)}`;
  const { doc } = underBudget(1000, () => fromRdoc(long));
  assert.deepEqual(doc.blocks[0].content, [t(`a:${'<'.repeat(100_000)}`)]);
});

test('an ordered list starts at its first number, so the start toRdoc writes reads back; 1, a letter or a number past a safe integer is no start', () => {
  const p = (value) => ({ type: 'paragraph', content: [t(value)] });
  const ordered = (start, ...words) => ({ type: 'list', ordered: true, ...(start === undefined ? {} : { start }), items: words.map((w) => [t(w)]) });
  const blocks = [
    ordered(3, 'three', 'four'),
    p('Between.'),
    { type: 'list', ordered: false, items: [{ content: [t('outer')], children: [ordered(7, 'seven', 'eight')] }] },
    p('Between.'),
    ordered(0, 'zero'),
    p('Between.'),
    ordered(Number.MAX_SAFE_INTEGER, 'most'),
  ];
  const rdoc = toRdoc({ blocks });
  assert.equal(rdoc, `3. three\n4. four\n\nBetween.\n\n* outer\n  7. seven\n  8. eight\n\nBetween.\n\n0. zero\n\nBetween.\n\n${Number.MAX_SAFE_INTEGER}. most\n`);
  const { doc, notices } = fromRdoc(rdoc);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks, blocks);
  // A list toRdoc starts at 1 has no start, nor one led by a letter or by a number no safe integer holds;
  // leading zeros are the number's.
  assert.deepEqual(fromRdoc(toRdoc({ blocks: [ordered(1, 'one', 'two')] })).doc.blocks, [ordered(undefined, 'one', 'two')]);
  assert.deepEqual(fromRdoc('a. x\nb. y\n').doc.blocks, [ordered(undefined, 'x', 'y')]);
  assert.deepEqual(fromRdoc(`${Number.MAX_SAFE_INTEGER + 1}. x\n${'9'.repeat(40)}. y\n`).doc.blocks, [ordered(undefined, 'x', 'y')]);
  assert.deepEqual(fromRdoc('007. x\n').doc.blocks, [ordered(7, 'x')]);
  // A list's later numbers are not its start: 5. after 3. is the list's second item.
  assert.deepEqual(fromRdoc('3. x\n5. y\n').doc.blocks, [ordered(3, 'x', 'y')]);
  // 40,000 lists each opened by a number, and one number 300 kB long, read in under 1 s.
  const many = underBudget(1000, () => fromRdoc(`${'12. x\n* y\n'.repeat(20_000)}${'1'.repeat(300_000)}. z\n`));
  assert.equal(many.doc.blocks.length, 40_001);
  assert.deepEqual(many.doc.blocks.slice(0, 2), [ordered(12, 'x'), { type: 'list', ordered: false, items: [[t('y')]] }]);
  assert.deepEqual(many.doc.blocks.at(-1), ordered(undefined, 'z'));
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
  assert.deepEqual(format.ends, ['rdoc']);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list indents', `${' '.repeat(60_000)}* top\n${Array.from({ length: 60_000 }, (_, i) => `${' '.repeat(1 + (i % 100))}* word`).join('\n')}`, { budget: 2_000_000 }, 'word'],
    ['100,000 unclosed *bold runs', `${'*word '.repeat(50_000)}\n\n${'*word\n\n'.repeat(50_000)}`, { budget: 500_000 }, 'word'],
    ['20,000 nested {[ ]} link brackets', `${'{[word '.repeat(20_000)}${']}'.repeat(20_000)}\n\n${'{word [\n\n'.repeat(20_000)}`, { budget: 800_000 }, 'word'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromRdoc(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ['*a ', '_a ', '+a ', '<b>a ', '<tt>', '{a ', '{a}[', 'a[', 'a[b ', 'http:// ', 'link:', '\\', '* *a\n', '[a', 'a:: ', ':a: ', '=', '  a\n', '-*a']) {
    const { doc } = underBudget(1000, () => fromRdoc(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '=', '= ', '======= x', '*', '* ', '-', '1.', 'a.', '[]', '[a]', '::', 'a::', ':a:', '---', '  ', '  x', '{}[]', '{}[http://x]', '<b></b>', '<tt> </tt>', 'link:', 'http://', '\\', 'x\\']) {
    assert.equal(validate(fromRdoc(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});

test('a long run of words joined by _ . or - reads in linear time, a word[address] in it still a link', () => {
  for (const unit of ['a_', 'ab.', 'a-']) {
    const run = unit.repeat(200_000 / unit.length);
    const { doc } = underBudget(250, () => fromRdoc(run));
    assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t(run)] }]);
  }
  const { doc } = fromRdoc('see a_b.c-d foo[https://x.example/] and x_y[https://y.example/] end');
  assert.deepEqual(doc.blocks[0].content, [t('see a_b.c-d '), link('https://x.example/', 'foo'), t(' and '), link('https://y.example/', 'x_y'), t(' end')]);
});

test('an address RDoc will not link is passed over once: a link: inside it starts no new scan of the rest', () => {
  const run = `https://x/a\\*${'link:/'.repeat(40_000)}`;
  const { doc } = underBudget(250, () => fromRdoc(run));
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [{ type: 'link', href: 'https://x/a', children: [t('https://x/a')] }, t(`*${'link:/'.repeat(40_000)}`)] }]);
  // An address after a space is its own: the one before it, not linked, leaves it linked.
  assert.deepEqual(fromRdoc('link:/a link:ok.html\n').doc.blocks[0].content, [t('link:/a '), { type: 'link', href: './ok.html', children: [t('ok.html')] }]);
});
