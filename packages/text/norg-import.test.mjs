// SPDX-License-Identifier: Apache-2.0
// fromNorg: a Neorg note reads as a doc, its addresses pass safeUrl and safeImageUrl, the words of the
// note stay words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/norg.js';
import { fromNorg } from './norg-import.js';
import { toNorg } from './writers/norg.js';

const t = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [t(words)] });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const NOTE = `@document.meta
title: Field guide
description: How we camp
authors: Sam Lee
categories: [
  camping
  gear
]
created: 2026-03-01
@end

* Set up
** Marks
*bold* /italic/ _under_ -gone- \`mono\` ^up^ and a well-known path.
See {https://example.com/a}[the site], {https://example.com/b}, {:camp-map:}[the map], {:packing:* Food} and {* Set up}.

.image map.png

- one
-- ( ) two
-- (x) three
-- (-) four
~ first
~~ second

> quoted *words*
>> deeper

$ Tent
A shelter of cloth.

@code python
  print("{x}")
@end

@math
E = mc^2
@end

___

@table
a | b
@end
@table
c
@end
`;

test('a Neorg note reads as meta, headings, marks, links, an image, nested task lists, quotes, a definition, code, math and a divider', () => {
  const { doc, notices } = fromNorg(NOTE);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.meta, { description: 'How we camp', author: 'Sam Lee', tags: ['camping', 'gear'], date: '2026-03-01' });
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'heading', 'paragraph', 'image', 'list', 'list', 'blockquote', 'blockquote', 'list', 'code', 'equation', 'divider', 'paragraph', 'paragraph']);
  const [h1, h2, para, image, list, ordered, quote, deeper, defs, code, math] = doc.blocks;
  assert.deepEqual([h1.level, h1.content, h2.level], [1, [t('Set up')], 2]);
  assert.deepEqual(para.content, [
    { type: 'strong', children: [t('bold')] },
    t(' '),
    { type: 'em', children: [t('italic')] },
    t(' '),
    { type: 'underline', children: [t('under')] },
    t(' '),
    { type: 'strikethrough', children: [t('gone')] },
    t(' '),
    { type: 'code', value: 'mono' },
    t(' '),
    { type: 'text', value: 'up', marks: ['sup'] },
    t(' and a well-known path. See '),
    link('https://example.com/a', 'the site'),
    t(', '),
    link('https://example.com/b', 'https://example.com/b'),
    t(', '),
    link('./camp-map.json', 'the map'),
    t(', '),
    link('./packing.json#food', 'Food'),
    t(' and '),
    link('#set-up', 'Set up'),
    t('.'),
  ]);
  assert.deepEqual(image, { type: 'image', src: 'map.png' });
  assert.deepEqual(list, {
    type: 'list',
    ordered: false,
    items: [{ content: [t('one')], children: [{ type: 'list', ordered: false, task: true, items: [
      { content: [t('two')], checked: false },
      { content: [t('three')], checked: true },
      { content: [t('four')], checked: false },
    ] }] }],
  });
  assert.deepEqual(ordered, { type: 'list', ordered: true, items: [{ content: [t('first')], children: [{ type: 'list', ordered: true, items: [[t('second')]] }] }] });
  assert.deepEqual([quote.content, deeper.content], [[t('quoted '), { type: 'strong', children: [t('words')] }], [t('deeper')]]);
  assert.deepEqual(defs.items, [[{ type: 'strong', children: [t('Tent')] }, t(': A shelter of cloth.')]]);
  assert.deepEqual(code, { type: 'code', value: 'print("{x}")', lang: 'python' });
  assert.deepEqual(math, { type: 'equation', tex: 'E = mc^2', display: true });
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.kind, n.count]), [['markup_kept_as_text', 'norg', '@table', 2]]);
});

test('an unsafe address, or a file or image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromNorg('{javascript:alert(1)}[bad] {:../secret:}[up] {:$/root:}[root] {/ etc/passwd}\n\n.image ../x.png\n.image javascript:x.png\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.deepEqual(doc.blocks[0].content, [t('bad up root {/ etc/passwd}')]);
});

test('{ } < > in the note stay text, as written', () => {
  const { doc } = fromNorg('* <b>{x}</b>\n\nA { brace } and <script>alert(1)</script> and *<i>*.\n\n- {y} <z>\n');
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks[0].content, [t('<b>{x}</b>')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <script>alert(1)</script> and '), { type: 'strong', children: [t('<i>')] }, t('.')]);
  assert.deepEqual(doc.blocks[2].items, [[t('{y} <z>')]]);
});

test('a \\ before punctuation keeps it as text, so what toNorg escapes reads back as written', () => {
  const doc = {
    blocks: [
      { type: 'paragraph', content: [t('use *ptr* and a -b- c, {x} [1] | <y> /z/ _u_ ^s^ path\\to')] },
      { type: 'paragraph', content: [t('* not a heading')] },
      { type: 'paragraph', content: [t('see '), link('https://example.com/a', 'list [x] {y} here'), t('.')] },
      { type: 'paragraph', content: [{ type: 'strong', children: [t('a * b')] }, t(' and '), { type: 'code', value: 'a\\' }, t(' and '), { type: 'code', value: 'x*y' }] },
      { type: 'paragraph', content: [t('note x '), { type: 'text', value: '[1]', marks: ['sup'] }, t(' and y '), { type: 'text', value: 'a^b', marks: ['sup'] }] },
    ],
  };
  const norg = toNorg(doc, { body: true });
  assert.deepEqual(fromNorg(norg), { doc: { blocks: doc.blocks }, notices: [] });
});

test('\\\\ is one backslash, an escaped closer never ends a mark or link, and any other \\ stays as written', () => {
  const read = (s) => fromNorg(s).doc.blocks[0].content;
  assert.deepEqual(read('\\\\ *b* and \\\\\\*b\\* end'), [t('\\ '), { type: 'strong', children: [t('b')] }, t(' and \\*b* end')]);
  assert.deepEqual(read('*a \\* b* c'), [{ type: 'strong', children: [t('a * b')] }, t(' c')]);
  assert.deepEqual(read('/*a \\/ b*/'), [{ type: 'em', children: [{ type: 'strong', children: [t('a / b')] }] }]);
  assert.deepEqual(read('{https://example.com/q?a=1&b=2}[see \\{x\\} \\] at https://example.com/z]'), [link('https://example.com/q?a=1&b=2', 'see {x} ] at https://example.com/z')]);
  assert.deepEqual(read('C:\\Users\\me and https://example.com/a_b-c?x=1 is *fine*'), [t('C:\\Users\\me and https://example.com/a_b-c?x=1 is '), { type: 'strong', children: [t('fine')] }]);
  assert.deepEqual(read('`a\\*b` and `a\\` and *`x`*'), [{ type: 'code', value: 'a\\*b' }, t(' and '), { type: 'code', value: 'a\\' }, t(' and '), { type: 'strong', children: [{ type: 'code', value: 'x' }] }]);
  const sup = (value) => ({ type: 'text', value, marks: ['sup'] });
  assert.deepEqual(read('x ^x \\[1\\]^ y'), [t('x '), sup('x [1]'), t(' y')]);
  assert.deepEqual(read('x ^a \\^ b^ y'), [t('x '), sup('a ^ b'), t(' y')]);
  assert.deepEqual(read('x ^C:\\\\^ y'), [t('x '), sup('C:\\'), t(' y')]);
  assert.deepEqual(read('x ^C:\\Users^ y'), [t('x '), sup('C:\\Users'), t(' y')]);
  assert.deepEqual(read('a\\'), [t('a\\')]);
  assert.deepEqual(read('\\\\\\'), [t('\\\\')]);
});

test('a mark closes past the code or link it holds, so marked code with its own sign in it reads back as toNorg writes it', () => {
  const code = (value) => ({ type: 'code', value });
  const doc = {
    blocks: [
      { type: 'paragraph', content: [{ type: 'strong', children: [code('x* y')] }] },
      { type: 'paragraph', content: [{ type: 'em', children: [code('a/ b')] }, t(' and '), { type: 'underline', children: [code('f_ x')] }] },
      { type: 'paragraph', content: [{ type: 'strong', children: [t('run '), code('ls *'), t(' now')] }, t(' and '), { type: 'strikethrough', children: [code('a- b')] }] },
      { type: 'paragraph', content: [{ type: 'strong', children: [link('https://example.com/a*', 'go')] }, t(' and '), { type: 'em', children: [link('https://example.com/x/', 'see')] }] },
    ],
  };
  const norg = toNorg(doc, { body: true });
  assert.equal(norg.split('\n')[0], '*`x* y`*');
  assert.deepEqual(fromNorg(norg), { doc: { blocks: doc.blocks }, notices: [] });
  const read = (s) => fromNorg(s).doc.blocks[0].content;
  // Code or a link that never closes holds nothing, and a mark with no closer past it stays text.
  assert.deepEqual(read('*a `b* c'), [{ type: 'strong', children: [t('a `b')] }, t(' c')]);
  assert.deepEqual(read('*a {b* c'), [{ type: 'strong', children: [t('a {b')] }, t(' c')]);
  assert.deepEqual(read('*a `b* c` d'), [t('*a '), code('b* c'), t(' d')]);
  // A ` after a mark that never closes opens no code, so it hides no closer: / here is text, as it always was.
  assert.deepEqual(read('*a /`x* y`'), [{ type: 'strong', children: [t('a /`x')] }, t(' y`')]);
  assert.deepEqual(read('*/`x* y`/*'), [{ type: 'strong', children: [{ type: 'em', children: [code('x* y')] }] }]);
  // A mark's words are read with the code its closer skipped: a * hidden in code is code inside, never text.
  const marked = (s) => {
    const { doc } = fromNorg(s);
    assert.equal(validate(doc).ok, true, s);
    return doc.blocks[0].content;
  };
  assert.deepEqual(marked('*a /`x* y` b* c/'), [{ type: 'strong', children: [t('a /'), code('x* y'), t(' b')] }, t(' c/')]);
  assert.deepEqual(marked('*_/`x* y`_ b/'), [t('*'), { type: 'underline', children: [t('/'), code('x* y')] }, t(' b/')]);
  // Code right inside two marks that open only one in another: each closes past it, so the ` opens code.
  assert.deepEqual(marked('/-`x`-/'), [{ type: 'em', children: [{ type: 'strikethrough', children: [code('x')] }] }]);
  assert.deepEqual(marked('*/-`x* y`-/*'), [{ type: 'strong', children: [{ type: 'em', children: [{ type: 'strikethrough', children: [code('x* y')] }] }] }]);
  // Where one of them never closes, neither opens and the ` is text, so no closer is hidden.
  assert.deepEqual(marked('-/`a/ b`/- and *a -/`x* y`/ b*'), [{ type: 'strikethrough', children: [{ type: 'em', children: [code('a/ b')] }] }, t(' and '), { type: 'strong', children: [t('a -/`x')] }, t(' y`/ b*')]);
  const nested = { blocks: [{ type: 'paragraph', content: [{ type: 'strong', children: [{ type: 'em', children: [{ type: 'strikethrough', children: [code('x* y')] }] }] }] }] };
  assert.equal(toNorg(nested, { body: true }), '*/-`x* y`-/*\n');
  assert.deepEqual(fromNorg(toNorg(nested, { body: true })), { doc: nested, notices: [] });
});

test('code holding a backtick, which toNorg writes in free form as `|a`b|`, reads back as written, and `|a|` stays code |a|', () => {
  const code = (value) => ({ type: 'code', value });
  const doc = {
    blocks: [
      { type: 'paragraph', content: [t('run '), code('echo `date`'), t(' now')] },
      { type: 'paragraph', content: [code('`x'), t(' and '), code('x `y\\\\'), t(' and '), code('a `|')] },
      { type: 'paragraph', content: [{ type: 'strong', children: [code('a`b* c')] }] },
    ],
  };
  const norg = toNorg(doc, { body: true });
  assert.equal(norg, 'run `|echo `date`|` now\n\n`|`x|` and `|x `y\\\\|` and `|a `||`\n\n*`|a`b* c|`*\n');
  assert.equal(fromNorg(norg).doc.blocks[0].content[1].value, 'echo `date`');
  assert.deepEqual(fromNorg(norg), { doc, notices: [] });
  const read = (s) => fromNorg(s).doc.blocks[0].content;
  // Free form runs to the first |`, past a ` in its words; words with no ` are plain code, bars and all.
  assert.deepEqual(read('`||` and `|a`b|`'), [code('||'), t(' and '), code('a`b')]);
  assert.deepEqual(read('`|a|` and `|||`'), [code('|a|'), t(' and '), code('|||')]);
  // A first ` that only opens (a space before it) closes nothing, so the words run on to |`.
  assert.deepEqual(read('`|a `b` c|`'), [code('a `b` c')]);
  // A ` with a space after it closes plain code first: these are two codes, or code then text, as before.
  assert.deepEqual(read('`|foo` og `bar|`'), [code('|foo'), t(' og '), code('bar|')]);
  assert.deepEqual(read('`|a` b`|` c'), [code('|a'), t(' b`|` c')]);
  // A first ` that closes plain code, before a space or a stop, ends it there: two codes, as on main.
  const stops = { blocks: [{ type: 'paragraph', content: [code('|a'), t('. '), code('b|')] }] };
  assert.equal(toNorg(stops, { body: true }), '`|a`. `b|`\n');
  assert.deepEqual(fromNorg(toNorg(stops, { body: true })), { doc: stops, notices: [] });
  // A |` whose | a \ escapes closes no free form (\\| still does), so toNorg's \| stays text, and the code
  // after it opens there, as after any punctuation a \ keeps as text.
  const barred = { blocks: [{ type: 'paragraph', content: [code('|a'), t('.|'), code('x')] }] };
  assert.equal(toNorg(barred, { body: true }), '`|a`.\\|`x`\n');
  assert.deepEqual(fromNorg(toNorg(barred, { body: true })), { doc: barred, notices: [] });
  assert.deepEqual(read('`|a`b\\|` x|`'), [code('a`b\\|` x')]);
  assert.deepEqual(read('`|a`b\\\\|`'), [code('a`b\\\\')]);
  // With no |` after it, `| is the plain code it always was.
  assert.deepEqual(read('`|a` b'), [code('|a'), t(' b')]);
  // Code toNorg writes with bars at its ends and no ` reads back with its bars.
  const bars = { blocks: [{ type: 'paragraph', content: [t('pipe '), code('|a|'), t(' and '), code('||')] }] };
  assert.equal(toNorg(bars, { body: true }), 'pipe `|a|` and `||`\n');
  assert.deepEqual(fromNorg(toNorg(bars, { body: true })), { doc: bars, notices: [] });
  // Code whose first ` would close plain code, or whose last \ would escape the closing |, is written as
  // escaped words, never as free form that reads back as other code.
  const early = { blocks: [{ type: 'paragraph', content: [code('|foo` og `bar|'), t(' '), code('a`'), t(' '), code('a`b\\')] }] };
  assert.equal(toNorg(early, { body: true }), '\\|foo` og \\`bar\\| a` a`b\\\\\n');
  assert.deepEqual(fromNorg(toNorg(early, { body: true })).doc.blocks[0].content, [t('|foo` og `bar| a` a`b\\')]);
  // Free forms that never close each search for |` once: 300 kB reads in under 1 s.
  for (const unit of ['`|a ', '`|', '`|x`| ', '`|a` ', '`|a|` ', '`|a`b\\|` ']) {
    const { doc: big } = underBudget(1000, () => fromNorg(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(big).ok, true, unit);
  }
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
  assert.deepEqual(format.ends, ['norg']);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested - markers', `${'-'.repeat(60_000)} top\n${Array.from({ length: 60_000 }, (_, i) => `${'-'.repeat(1 + (i % 100))} word`).join('\n')}`, { budget: 2_000_000 }, 'word'],
    ['100,000 unclosed / runs', `${'/word '.repeat(50_000)}\n\n${'/word\n\n'.repeat(50_000)}`, { budget: 500_000 }, 'word'],
    ['an unclosed @code of 1 MB', `@code js\n${'some code here\n'.repeat(70_000)}`, { budget: 500_000 }, 'some code here'],
    ['40,000 escaped marks', 'see \\*x\\* and *bold \\* star* now\n\n'.repeat(20_000), { budget: 200_000 }, 'bold'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromNorg(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // A { inside another's target is no link, so no two targets share a character: 100 kB of { then spaces
  // under one } reads in under 1 s.
  {
    const { doc } = underBudget(1000, () => fromNorg(`${'{'.repeat(50_000)}${' '.repeat(50_000)}}`));
    assert.equal(validate(doc).ok, true);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ['*a ', '/a ', '`a ', '{a ', '{x}[a ', '*`a ', '/`a* ', '*{x}[a* ', '*a `x*` ', '@code\n', '- (x) _a\n', '> -a\n', '$ ^a\n', '~', '\\', '\\*', '*\\* ', '{x}[\\]', '\\\\*a ']) {
    const { doc } = underBudget(1000, () => fromNorg(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '*', '* ', '******* deep', '-', '- ( )', '~~ x', '>', '$', '$ x', '@end', '@code', '@document.meta\n@end', '.image', '___', '---', '{}', '{}[]', '{:x:}', '{* }', '**', '``']) {
    assert.equal(validate(fromNorg(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});

test('a quote\'s last > line "— name", which toNorg writes for its cite, reads back as that cite', () => {
  const blocks = [
    { type: 'blockquote', content: [t('Go '), { type: 'em', children: [t('slowly')] }, t('.')], cite: 'Ada *Example* {x}' },
    { type: 'blockquote', content: [t('— not a cite, the only line')] },
  ];
  const norg = toNorg({ blocks }, { body: true });
  assert.ok(norg.includes('> Go /slowly/.\n> — Ada \\*Example\\* \\{x\\}\n'), norg);
  const { doc } = fromNorg(norg);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks, blocks);
  // A — line run on under the quote, with no > of its own, is words; so is a — line holding a mark.
  assert.deepEqual(fromNorg('> Go.\n— Ada\n').doc.blocks, [{ type: 'blockquote', content: [t('Go. — Ada')] }]);
  assert.deepEqual(fromNorg('> Go.\n> — *Ada*\n').doc.blocks, [{ type: 'blockquote', content: [t('Go. — '), { type: 'strong', children: [t('Ada')] }] }]);
  // Many lines, a long cite: read in linear time.
  const n = 60_000;
  const read = underBudget(1000, () => fromNorg(`${'> a\n'.repeat(n)}> — ${'b '.repeat(n)}c\n`));
  assert.equal(read.doc.blocks[0].cite, `${'b '.repeat(n)}c`);
});

test('a mark right after punctuation toNorg escapes (a \\/ before _u_, a \\$ before `c`) opens, so the mark reads back', () => {
  const read = (s) => fromNorg(s).doc.blocks[0].content;
  const mark = (type, value) => (type === 'code' ? { type, value } : { type, children: [t(value)] });
  const MARK = { strong: 'strong', em: 'em', underline: 'underline', strike: 'strikethrough', code: 'code' };
  // Every punctuation character toNorg writes with a \ before a mark that follows it, before every mark.
  for (const ch of '!$%&,-/<>\\]|}') {
    for (const [mark_, type] of Object.entries(MARK)) {
      const blocks = [{ type: 'paragraph', content: [{ type: 'text', value: `a ${ch}` }, { type: 'text', value: 'b', marks: [mark_] }, t(' c')] }];
      const norg = toNorg({ blocks }, { body: true });
      assert.ok(norg.startsWith(`a \\${ch}`), norg);
      assert.deepEqual(read(norg), [t(`a ${ch}`), mark(type, 'b'), t(' c')], norg);
    }
  }
  // The same with two marks: the escaped - is never read as a third mark of the chain before the code.
  assert.deepEqual(read('a \\-/`b`/ c'), [t('a -'), { type: 'em', children: [{ type: 'code', value: 'b' }] }, t(' c')]);
  // A bare letter or digit before an opener still keeps it as text, and so does an escaped one at a mark's start.
  assert.deepEqual(read('a\\b*c* 1*d*'), [t('a\\b*c* 1*d*')]);
  assert.deepEqual(read('*\\/_u_*'), [{ type: 'strong', children: [t('/'), { type: 'underline', children: [t('u')] }] }]);
  // Many escapes, each before a mark: read in linear time.
  const n = 40_000;
  const doc = underBudget(1000, () => fromNorg(`${'x \\/_u_ '.repeat(n)}end`));
  assert.equal(doc.doc.blocks[0].content.filter((node) => node.type === 'underline').length, n);
});

test('a mark right after a mark, a link or code that toNorg writes (/a//b/, {url}[a]*b*, {url}[a]`c`) opens, so both read back', () => {
  const read = (s) => fromNorg(s).doc.blocks[0].content;
  const mark = (type, value) => (type === 'code' ? { type, value } : { type, children: [t(value)] });
  const TYPES = ['strong', 'em', 'underline', 'strikethrough', 'code'];
  const A = { link: link('https://example.com/', 'a'), ...Object.fromEntries(TYPES.map((k) => [k, mark(k, 'a')])) };
  // Every mark or link, then every mark glued to it: written and read back as the same two pieces.
  for (const [name, first] of Object.entries(A)) {
    for (const type of TYPES) {
      const content = [t('x '), first, mark(type, 'b'), t(' y')];
      const norg = toNorg({ blocks: [{ type: 'paragraph', content }] }, { body: true });
      assert.deepEqual(read(norg), content, `${name} then ${type}: ${norg}`);
    }
  }
  // A letter, or a sign no mark closed, before an opener still keeps it as text.
  assert.deepEqual(read('a/b/ x --c- y'), [t('a/b/ x --c- y')]);
  // Before code too: a - or / that ends no mark is text, and code opens only after one that does.
  assert.deepEqual(read('foo-`bar`'), [t('foo-`bar`')]);
  assert.deepEqual(read('https://a/`x`'), [t('https://a/`x`')]);
  assert.deepEqual(read('*a foo-`x* y`'), [{ type: 'strong', children: [t('a foo-`x')] }, t(' y`')]);
  assert.deepEqual(read('/*a*/`b`'), [{ type: 'em', children: [mark('strong', 'a')] }, mark('code', 'b')]);
  assert.deepEqual(read('a /b foo/`x`'), [t('a '), mark('em', 'b foo'), mark('code', 'x')]);
  // A sign that only looks like a closer, as the marks it might end never open or end past it, leaves the code as text.
  assert.deepEqual(read('/a -b /c/ d-`x`'), [mark('em', 'a -b /c'), t(' d-`x`')]);
  assert.deepEqual(read('-/a/`x`'), [t('-/a/`x`')]);
  assert.deepEqual(read('/a /-b-`x`/'), [mark('em', 'a /-b-`x`')]);
  // Code right after a mark ends before the next code the line holds, and inside the mark around it.
  assert.deepEqual(read('/a/`b `c` d`'), [mark('em', 'a'), t('`b '), mark('code', 'c'), t(' d`')]);
  assert.deepEqual(read('*x /a/`b* c`*'), [{ type: 'strong', children: [t('x '), mark('em', 'a'), t('`b')] }, t(' c`*')]);
  // Code holding a backtick, which toNorg writes in free form, reads back without its bars after a mark too.
  const free = [mark('em', 'a'), mark('code', 'b`c')];
  assert.equal(toNorg({ blocks: [{ type: 'paragraph', content: free }] }, { body: true }), '/a/`|b`c|`\n');
  assert.deepEqual(read('/a/`|b`c|`'), free);
  assert.deepEqual(read('/a/`|b|` x'), [mark('em', 'a'), mark('code', '|b|'), t(' x')]);
  // Many italic runs side by side: read in linear time.
  const n = 40_000;
  const doc = underBudget(1000, () => fromNorg(`x ${'/a/'.repeat(n)} end`));
  assert.equal(doc.doc.blocks[0].content.filter((node) => node.type === 'em').length, n);
  // And many italic runs each with code right after it, or with a backtick that ends no code: linear too.
  const coded = underBudget(1000, () => fromNorg(`x ${'/a/`b`'.repeat(n)} end`));
  assert.equal(coded.doc.blocks[0].content.filter((node) => node.type === 'code').length, n);
  underBudget(1000, () => fromNorg(`x ${'/a/`b '.repeat(n)}`));
});
