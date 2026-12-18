// SPDX-License-Identifier: Apache-2.0
// fromTextile: a Textile page reads as a doc, every shared case toTextile writes reads back with its words,
// and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { toTextile } from './textile.js';
import { fromTextile } from './textile-import.js';
import { format } from './formats/textile.js';

const t = (value) => ({ type: 'text', value });
const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const PAGE = `h1. Field guide

h2(#setup). Set up

h3(intro){color:red}. Before you go

*strong* **bold** _em_ __italic__ -struck- +added+ @x*y@ ^up^ ~down~ and [*hug*]ged, "the site(home)":https://example.com/b. Fish &amp; chips&#33;[1]

* one
** two
*# three
# first

|_. Name |_. Count |
| beans |\\2. 4 |

bc.. first();

second();

p. After the code.

bq. Words worth keeping.

!./img/map.png(The map)!

<pre><code class="ruby">puts 1 < 2</code></pre>

---

fn1. A note on fish.
`;

test('a Textile page reads as a title, headings with ids, marks, links, lists, a table, code, a quote, an image and a note', () => {
  const { doc, notices } = fromTextile(PAGE);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'heading', 'paragraph', 'list', 'list', 'table', 'code', 'paragraph', 'blockquote', 'image', 'code', 'divider', 'footnote']);
  const [setup, before, marks, bullets, numbers, table, code, after, quote, image, pre, , notes] = doc.blocks;
  assert.deepEqual(setup, { type: 'heading', level: 2, id: 'setup', content: [t('Set up')] });
  assert.deepEqual(before, { type: 'heading', level: 3, content: [t('Before you go')] });
  assert.deepEqual(marks.content, [
    { type: 'strong', children: [t('strong')] },
    t(' '),
    { type: 'strong', children: [t('bold')] },
    t(' '),
    { type: 'em', children: [t('em')] },
    t(' '),
    { type: 'em', children: [t('italic')] },
    t(' '),
    { type: 'strikethrough', children: [t('struck')] },
    t(' '),
    { type: 'underline', children: [t('added')] },
    t(' '),
    { type: 'code', value: 'x*y' },
    t(' '),
    { type: 'text', value: 'up', marks: ['sup'] },
    t(' '),
    { type: 'text', value: 'down', marks: ['sub'] },
    t(' and '),
    { type: 'strong', children: [t('hug')] },
    t('ged, '),
    { type: 'link', href: 'https://example.com/b', children: [t('the site')] },
    t('. Fish & chips![1]'),
  ]);
  assert.deepEqual(bullets.items[0].content, [t('one')]);
  assert.deepEqual(bullets.items[0].children.map((l) => [l.ordered, l.items]), [[false, [[t('two')]]], [true, [[t('three')]]]]);
  assert.deepEqual(numbers, { type: 'list', ordered: true, items: [[t('first')]] });
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [t('4')]]] });
  assert.deepEqual(code, { type: 'code', value: 'first();\n\nsecond();' });
  assert.deepEqual(after, { type: 'paragraph', content: [t('After the code.')] });
  assert.deepEqual(quote, { type: 'blockquote', content: [t('Words worth keeping.')] });
  assert.deepEqual(image, { type: 'image', src: './img/map.png', alt: 'The map' });
  assert.deepEqual(pre, { type: 'code', value: 'puts 1 < 2', lang: 'ruby' });
  assert.deepEqual(notes, { type: 'footnote', notes: [{ text: 'A note on fish.' }] });
});

test('notes are numbered as they stand, and their markers follow', () => {
  const { doc } = fromTextile('Salt[7] and pepper[3].\n\nfn7. Sea salt.\n\nfn3. Black.\n');
  assert.deepEqual(doc.blocks[0].content, [t('Salt[1] and pepper[2].')]);
  assert.deepEqual(doc.blocks[1].notes, [{ text: 'Sea salt.' }, { text: 'Black.' }]);
});

test('an unsafe address, or an image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromTextile('"bad":javascript:alert(1) !../x.png(out)! !/etc/x.png(root)! !javascript:x.png(js)!\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(strings(doc.blocks[0].content).join(''), 'bad out root js');
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['paragraph', 'list']);
  assert.deepEqual(format.ends, ['textile']);
});

test('every shared case written by toTextile imports back with every word the Textile holds', async () => {
  let seen = 0;
  for (const { name, blocks } of await fixtureCases()) {
    seen++;
    const out = toTextile({ blocks });
    const { doc } = fromTextile(out);
    assert.equal(validate(doc).ok, true, name);
    const back = new Set(wordsIn(strings(doc).join(' ')));
    // The words the Textile shows: its own words once its character references are read.
    const shown = new Set(wordsIn(out.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&(?:amp|lt|gt);/g, ' ')));
    const lost = [...new Set(wordsIn(strings(blocks).join(' ')))].filter((w) => shown.has(w) && !back.has(w));
    assert.deepEqual(lost, [], name);
  }
  assert.ok(seen > 100, 'no shared cases');
});

test('link words ending in a (group) read back whole, never as the link title, beside marks, addresses and other links', () => {
  const a = (children, href = 'https://example.com/a') => ({ type: 'link', href, children });
  const round = (...content) => fromTextile(toTextile({ blocks: [{ type: 'paragraph', content }] })).doc.blocks;
  const one = (...content) => [{ type: 'paragraph', content }];
  for (const words of ['words (aside)', 'f(x)', '(aside)', 'x (y) (z)', 'https://example.com/a (mirror)', 'a (b) c', 'ABC(def)']) {
    assert.deepEqual(round(a([t(words)])), one(a([t(words)])), words);
  }
  assert.deepEqual(round(a([t('a ('), { type: 'strong', children: [t('b')] }, t(')')])), one(a([t('a ('), { type: 'strong', children: [t('b')] }, t(')')])));
  assert.deepEqual(round(a([{ type: 'em', children: [t('(x)')] }])), one(a([{ type: 'em', children: [t('(x)')] }])));
  assert.deepEqual(round(a([t('one (1)')]), a([t('two (2)')])), one(a([t('one (1)')]), a([t('two (2)')])));
  assert.deepEqual(round(a([t('f(x)')]), t('s')), one(a([t('f(x)')]), t('s')));
  // Text out of a link, and a written title, are read as before.
  assert.deepEqual(round(t('plain (aside) and f(x)')), one(t('plain (aside) and f(x)')));
  assert.deepEqual(fromTextile('"the site(home)":https://example.com/b\n').doc.blocks, one(a([t('the site')], 'https://example.com/b')));
});

test('100,000 links whose words end in a (group) are written and read in linear time, and past the budget end on its notice', () => {
  const content = Array.from({ length: 100_000 }, (_, i) => ({ type: 'link', href: 'https://example.com/a', children: [t(`w${i} (n)`)] }));
  const out = underBudget(1000, () => toTextile({ blocks: [{ type: 'paragraph', content }, { type: 'paragraph', content: [{ type: 'link', href: 'https://example.com/a', children: [t(`${'('.repeat(300_000)})`)] }] }] }));
  assert.equal(out.match(/&#40;n\)":/g).length, 100_000);
  const { doc, notices } = underBudget(1000, () => fromTextile(out, { budget: 500_000 }));
  assert.equal(validate(doc).ok, true);
  assert.equal(notices.at(-1)?.code, 'import_work_spent');
  assert.equal(doc.blocks.at(-1).type, 'paragraph');
  // What was read before the cut keeps its words whole; nothing past it is a half-read link.
  const links = doc.blocks.flatMap((b) => b.content ?? []).filter((n) => n.type === 'link');
  assert.ok(links.every((n, i) => n.children[0].value === `w${i} (n)`));
});

test('code holding a mark character, inside that mark, reads back whole: a closer in the code is the code\'s', () => {
  const round = (...content) => fromTextile(toTextile({ blocks: [{ type: 'paragraph', content }] })).doc;
  const one = (...content) => [{ type: 'paragraph', content }];
  const code = (value) => ({ type: 'code', value });
  for (const [mark, node, values] of [
    [['strong', 'code'], 'strong', ['*.txt', 'f(*)', 'a*, b', 'x* y', '**kw*.', 'a@b* c', 'e@x *.y']],
    [['em', 'code'], 'em', ['my_file_.py', '_a_ b', 'x_; y']],
    [['s', 'code'], 'strikethrough', ['a-b- c', 'x-.y']],
    [['underline', 'code'], 'underline', ['a+b+ c', 'n+, m']],
  ]) {
    for (const value of values) {
      const doc = round(t('see '), { type: 'text', value, marks: mark }, t(' ok'));
      assert.equal(validate(doc).ok, true, value);
      assert.deepEqual(doc.blocks, one(t('see '), { type: node, children: [code(value)] }, t(' ok')), value);
    }
  }
  // Written by hand: [@code@] and <code> in a mark, and a mark's closer after a code span.
  assert.deepEqual(fromTextile('*[@*.txt@]* files').doc.blocks, one({ type: 'strong', children: [code('*.txt')] }, t(' files')));
  assert.deepEqual(fromTextile('_[@a_.b@]_').doc.blocks, one({ type: 'em', children: [code('a_.b')] }));
  assert.deepEqual(fromTextile('*<code>a* b</code>* c').doc.blocks, one({ type: 'strong', children: [code('a* b')] }, t(' c')));
  assert.deepEqual(fromTextile('*a [@b* c@] d* e').doc.blocks, one({ type: 'strong', children: [t('a '), code('b* c'), t(' d')] }, t(' e')));
  // A mark with no closer outside the code stays as written; code and marks away from each other read as before.
  assert.deepEqual(fromTextile('*a [@b* c@]').doc.blocks, one(t('*a '), code('b* c')));
  assert.deepEqual(fromTextile('*a* @b@ _c_').doc.blocks, one({ type: 'strong', children: [t('a')] }, t(' '), code('b'), t(' '), { type: 'em', children: [t('c')] }));
});

test('code the loop may never read, as an @ after an unclosed mark or in a link, an image or other code, hides no mark after it', () => {
  const one = (...content) => [{ type: 'paragraph', content }];
  const bold = { type: 'strong', children: [t('bold')] };
  const code = { type: 'code', value: 'y' };
  const href = 'https://example.org';
  for (const [input, blocks] of [
    ['-@x *bold* @y@', one(t('-@x '), bold, t(' '), code)],
    ['_-@x *bold* @y@', one(t('_-@x '), bold, t(' '), code)],
    // The first * closes at bold's, as before: the @ after it opens no code that would hide it.
    ['*@x *bold* @y@', one({ type: 'strong', children: [t('@x *bold')] }, t(' '), code)],
    ['["@x":https://example.org] *bold* @y@', one({ type: 'link', href, children: [t('@x')] }, t(' '), bold, t(' '), code)],
    ['"@x":https://example.org *bold* @y@', one({ type: 'link', href, children: [t('@x')] }, t(' '), bold, t(' '), code)],
    ['"w":https://example.org/(@x) *bold* @y@', one({ type: 'link', href: `${href}/(@x)`, children: [t('w')] }, t(' '), bold, t(' '), code)],
    ['*"@x":https://example.org* *bold* @y@', one({ type: 'strong', children: [{ type: 'link', href, children: [t('@x')] }] }, t(' '), bold, t(' '), code)],
    ['-"-@x *bold* @y@', one({ type: 'strikethrough', children: [t('"')] }, t('@x '), bold, t(' '), code)],
    ['!a.png(@x)! *bold* @y@', [{ type: 'image', src: 'a.png', alt: '@x' }, { type: 'paragraph', content: [bold, t(' '), code] }]],
  ]) {
    const { doc } = fromTextile(input);
    assert.equal(validate(doc).ok, true, input);
    assert.deepEqual(doc.blocks, blocks, input);
  }  // A [@ or <code> that a link, @code@ or other code may hold is no span: *bold* stays strong.
  const strong = (doc) => JSON.stringify(doc).includes('{"type":"strong","children":[{"type":"text","value":"bold"}]}');
  for (const input of [
    '-":https://e.org/(@x)":https://e.org<code>[@ *bold* .@"@]',
    'a["a":https://e.org/(@x)  *bold* .^!~@ ',
    '+@][@-^[@] *bold* (_@]!@:^',
    '~@]@[@*<code>@] *bold* </code>',
    '*@][@*@ *bold* ',
    '</code>_":https://e.org":https://e.org/(@x) *bold* )<code>@_ </code>',
  ]) {
    const { doc } = fromTextile(input);
    assert.equal(validate(doc).ok, true, input);
    assert.ok(strong(doc), input);
  }
});

test('100,000 marks over code holding their closer read in linear time', () => {
  // And with code at the start, each link, image or @code@ that may hold a span looked at once.
  for (const unit of ['*@a* @* ', '*[@a*@]* ', '_<code>a_ </code>_ ', ' @a*@ *', '["a":', '"[@a":https://e.org ', '(!a ', '!x.png([@a)! ', '(@a ', '-@x *b* ', `${'*'.repeat(50)}"`, '(!a!:']) {
    const input = `[@x@] ${unit.repeat(Math.ceil(1_000_000 / unit.length))}`;
    const { doc } = underBudget(1000, () => fromTextile(input, { budget: 1e12 }));
    assert.equal(validate(doc).ok, true, unit);
  }
  // An address ending in a run of ) with no ( is cut in one pass, whichever opener asks for it.
  for (const n of [200_000, 600_000]) {
    const { doc } = underBudget(1000, () => fromTextile(`[@x@] -"x":a${')'.repeat(n)}`, { budget: 1e12 }));
    assert.equal(validate(doc).ok, true, String(n));
    assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [{ type: 'code', value: 'x' }, t(` -"x":a${')'.repeat(n)}`)] }], String(n));
  }
  const content = Array.from({ length: 50_000 }, (_, i) => [{ type: 'text', value: `a${i}* b`, marks: ['strong', 'code'] }, t(' ')]).flat();
  const { doc } = underBudget(1000, () => fromTextile(toTextile({ blocks: [{ type: 'paragraph', content }] }), { budget: 1e12 }));
  assert.equal(validate(doc).ok, true);
  const strong = doc.blocks[0].content.filter((n) => n.type === 'strong');
  assert.equal(strong.length, 50_000);
  assert.ok(strong.every((n, i) => n.children[0].type === 'code' && n.children[0].value === `a${i}* b`));
});

test('link words holding a long run of white space read in linear time, a (title) after it cut as before', () => {
  const a = (value) => ({ type: 'link', href: 'https://example.com/a', children: [t(value)] });
  // A run with no ( after it: each of its spaces once, not the run again from each.
  for (const gap of [' ', ' \t']) {
    const run = gap.repeat(100_000 / gap.length);
    const { doc } = underBudget(1000, () => fromTextile(`"a${run}b":https://example.com/a\n`));
    assert.equal(validate(doc).ok, true, JSON.stringify(gap));
    assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [a(`a${run}b`)] }], JSON.stringify(gap));
  }
  // A title after the run is cut with the white space before it.
  const { doc } = underBudget(1000, () => fromTextile(`"a${' '.repeat(100_000)}(home)":https://example.com/a\n`));
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [a('a')] }]);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list markers', `* top\n${'*'.repeat(60_000)} word\n${Array.from({ length: 60_000 }, (_, i) => `${'*'.repeat(1 + (i % 100))} word`).join('\n')}`, undefined, 'word'],
    ['a bc.. block of 1 MB with no end', `bc.. start\n${'some code here\n\n'.repeat(62_500)}`, { budget: 500_000 }, 'some code here'],
    ['a 10,000 by 10,000 table', `${'|_. head '.repeat(10_000)}|\n${'| cell |\n'.repeat(10_000)}`, undefined, 'cell'],
    ['a bq.. block of 1 MB', `bq.. ${'quoted words\n\n'.repeat(75_000)}`, { budget: 500_000 }, 'quoted words'],
    ['100,000 unclosed * runs', `${'*word '.repeat(50_000)}\n\n${'*word\n\n'.repeat(50_000)}`, { budget: 500_000 }, 'word'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromTextile(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ['*a ', '_a ', '-a ', '@a ', '"a ', '["a":', '[*a ', '!a ', '!<', '<code>', '<pre>\n', '|', '* *a\n', 'bc.. a\n\n']) {
    const { doc } = underBudget(1000, () => fromTextile(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', 'h1.', 'h1. ', 'h7. x', 'p.', 'bc.', 'bc..', 'bq..', 'fn1.', '*', '#', '|', '|_.', '||', '<pre>', '</pre>', '""', '"":', '"a":', '!!', '!(x)!', '[*]', '&#0;', '&#xFFFFFF;', '&#55296;', '---', '@@', '<code></code>']) {
    assert.equal(validate(fromTextile(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
