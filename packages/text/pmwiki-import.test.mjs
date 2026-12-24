// SPDX-License-Identifier: Apache-2.0
// fromPmWiki: a PmWiki page's source reads as a doc, its addresses pass safeUrl and safeImageUrl, the
// words of the page stay words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { format } from './formats/pmwiki.js';
import { fromPmWiki } from './pmwiki-import.js';
import { toPmWiki } from './writers/pmwiki.js';

const t = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [t(words)] });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const PAGE = `(:title Field guide:)
! Set up
!! Gear

'''Bold ''and italic'' done''' and [[https://example.com/b|the site]], [[Camp Site]], [[Trips.Summer]], [[the map -> Main.Map]], https://example.com/a.
Attach:map.png"The map" and @@mono@@ {+under+} {-gone-} [@a '''b'''@] [=''raw''=] '''''both'''''

* one
** two
## three
* four

:Tent:a place to sleep
:Pegs:hold it down

||border=1
||!Name ||!Count ||
||beans ||[[Pack|4]] ||

[@
print("{x}")
@]

----

->A quote that
->runs on.

 indented code
 more

(:include Other:) (:include Again:)
`;

test('a PmWiki page reads as a title, headings, marks, links, an image, nested lists, definitions, a table, code, a divider and a quote', () => {
  const { doc, notices } = fromPmWiki(PAGE);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'heading', 'paragraph', 'image', 'paragraph', 'list', 'list', 'table', 'code', 'divider', 'blockquote', 'code']);
  const [h1, h2, para, image, marks, list, terms, table, code, , quote, pre] = doc.blocks;
  assert.deepEqual([h1, h2], [{ type: 'heading', level: 1, content: [t('Set up')] }, { type: 'heading', level: 2, content: [t('Gear')] }]);
  assert.deepEqual(para.content, [
    { type: 'strong', children: [t('Bold '), { type: 'em', children: [t('and italic')] }, t(' done')] },
    t(' and '),
    link('https://example.com/b', 'the site'),
    t(', '),
    link('./camp-site.json', 'Camp Site'),
    t(', '),
    link('./trips-summer.json', 'Trips.Summer'),
    t(', '),
    link('./main-map.json', 'the map'),
    t(', '),
    link('https://example.com/a', 'https://example.com/a'),
    t('.'),
  ]);
  assert.deepEqual(image, { type: 'image', src: 'map.png', alt: 'The map' });
  assert.deepEqual(marks.content.filter((n) => n.type !== 'text'), [
    { type: 'code', value: 'mono' },
    { type: 'underline', children: [t('under')] },
    { type: 'strikethrough', children: [t('gone')] },
    { type: 'code', value: "a '''b'''" },
    { type: 'strong', children: [{ type: 'em', children: [t('both')] }] },
  ]);
  assert.ok(strings(marks).includes(" ''raw'' "), '[= =] keeps its words as written');
  assert.equal(list.ordered, false);
  assert.deepEqual(list.items.map((i) => (Array.isArray(i) ? i : i.content)), [[t('one')], [t('four')]]);
  assert.deepEqual(list.items[0].children.map((l) => [l.ordered, l.items]), [[false, [[t('two')]]], [true, [[t('three')]]]]);
  assert.deepEqual(terms.items, [[{ type: 'strong', children: [t('Tent')] }, t(': a place to sleep')], [{ type: 'strong', children: [t('Pegs')] }, t(': hold it down')]]);
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [link('./pack.json', '4')]]] });
  assert.deepEqual(code, { type: 'code', value: 'print("{x}")' });
  assert.deepEqual(quote, { type: 'blockquote', content: [t('A quote that runs on.')] });
  assert.deepEqual(pre, { type: 'code', value: 'indented code\nmore' });
  assert.equal(JSON.stringify(doc).includes('include'), false, 'directives are left out');
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.name, n.count]), [['pmwiki_directive_dropped', 'pmwiki', 'include', 2]]);
});

test('a definition list can share a parent with bullet lists at the same depth', () => {
  const { doc } = fromPmWiki('* Gear\n** Tent\n:::Cairn:A pile of stones\n*** Pegs\n** Stove\n* Food\n');
  assert.deepEqual(doc.blocks, [{
    type: 'list', ordered: false, items: [
      { content: [t('Gear')], children: [{
        type: 'list', ordered: false, items: [
          {
            content: [t('Tent')], children: [
              { type: 'list', ordered: false, items: [{ content: [{ type: 'strong', children: [t('Cairn')] }], children: [{ type: 'paragraph', content: [t('A pile of stones')] }] }] },
              { type: 'list', ordered: false, items: [[t('Pegs')]] },
            ],
          },
          [t('Stove')],
        ],
      }] },
      [t('Food')],
    ],
  }]);
});

test('Hourly audit P2 2: colons inside either literal form stay in definition terms', () => {
  const source = '* Parent\n::[=Trail: north=]:Follow\n::[@Trail: south@]:Return\n';
  const definition = (term, value) => ({
    content: [{ type: 'strong', children: [term] }],
    children: [{ type: 'paragraph', content: [t(value)] }],
  });
  assert.deepEqual(fromPmWiki(source).doc.blocks, [{
    type: 'list', ordered: false, items: [{
      content: [t('Parent')],
      children: [{
        type: 'list', ordered: false, items: [
          definition(t('Trail: north'), 'Follow'),
          definition({ type: 'code', value: 'Trail: south' }, 'Return'),
        ],
      }],
    }],
  }]);

  assert.deepEqual(fromPmWiki(':[=Trail: north=]:Follow').doc.blocks, [{
    type: 'list', ordered: false, items: [[{ type: 'strong', children: [t('Trail: north')] }, t(': Follow')]],
  }]);
});

test('\\\\ at the end of a line is a line break in every block; \\ alone joins the lines; [= =] and [@ @] keep a backslash as a word', () => {
  const read = (src) => fromPmWiki(src).doc.blocks;
  const para = (value) => [{ type: 'paragraph', content: [t(value)] }];
  assert.deepEqual(read('a\\\\\ny\n'), para('a\ny'));
  assert.deepEqual(read('a\\\\\\\n   y\n'), para('a\n\ny'), '\\\\\\ is two breaks, the spaces after them left out');
  assert.deepEqual(read('a\\\ny\n'), para('ay'), 'one \\ joins the lines');
  assert.deepEqual(read('a\\\\ y\n'), para('a\\\\ y'), 'not at the end of a line: as written');
  assert.deepEqual(read('a\\\\'), para('a\\\\'), 'no line after it: as written');
  assert.deepEqual(read('* a\\\\\nb\n* c\n'), [{ type: 'list', ordered: false, items: [[t('a\nb')], [t('c')]] }]);
  assert.deepEqual(read('!! H\\\\\nmore\n'), [{ type: 'heading', level: 2, content: [t('H\nmore')] }]);
  assert.deepEqual(read('||a\\\\\nb||c||\n'), [{ type: 'table', rows: [[[t('a\nb')], [t('c')]]] }]);
  // The next line is joined before it is read, so its -> is a word, as PmWiki shows it.
  assert.deepEqual(read('->a\\\\\n->b\n'), [{ type: 'blockquote', content: [t('a\n->b')] }]);
  // As the writer escapes them: a literal backslash, never a break.
  assert.deepEqual(read('a[=\\\\=]\ny\n'), para('a\\\\ y'));
  assert.deepEqual(read('a [=x\\\\\ny=] [@p\\\\\nq@]\n'), [{ type: 'paragraph', content: [t('a x\\\\ y '), { type: 'code', value: 'p\\\\ q' }] }]);
  assert.deepEqual(read('[@\nx\\\\\ny\n@]\n'), [{ type: 'code', value: 'x\\\\\ny' }]);
  // Notices name the line of the source, joined lines counted.
  assert.deepEqual(fromPmWiki('a\\\\\nb\n\n(:x:)\n').notices.map((n) => n.line), [4]);
});

test('a directive notice names the line of the source it is on, inside joined lines and paragraphs too', () => {
  const lines = (src) => fromPmWiki(src).notices.map((n) => [n.name, n.line]);
  // In a heading, joined by \\ and by \.
  assert.deepEqual(lines('! Heading\\\\\n(:include Other:)\n'), [['include', 2]]);
  assert.deepEqual(lines('! Heading\\\n(:include Other:)\n'), [['include', 2]]);
  assert.deepEqual(lines('!! A\\\\\nb\\\n(:if x:) c\\\\\n(:else:)\n'), [['if', 3], ['else', 4]]);
  // In a paragraph, on its third line.
  assert.deepEqual(lines('one\ntwo\\\\\nthree (:include A:)\n\n(:include B:)\n'), [['include', 3]]);
  assert.equal(fromPmWiki('one\ntwo\\\\\nthree (:include A:)\n\n(:include B:)\n').notices[0].count, 2);
  // In a list item, after (:title:) and a (: in [= =], each skipped.
  assert.deepEqual(lines('(:title T:)\n* a [=(:x:)=]\\\\\n(:x:)\n* b\\\n(:y:)\n'), [['x', 3], ['y', 5]]);
  // A directive after a [@ @] block that holds a (: of the same name.
  assert.deepEqual(lines('[@\n(:x:)\n@]\nword\\\\\n(:x:)\n'), [['x', 5]]);
  // A directive with no (: recorded, as a [= that a blank line splits from its =] leaves it, never
  // takes a later block's line: the lookahead stops at its block's last line.
  for (const block of ['(:x:)=]', '* (:x:)=]', '||(:x:)=] ||', '->(:x:)=]', ':t:(:x:)=]', '! (:x:)=]']) {
    assert.deepEqual(lines(`[=a\n\n${block}\n\nb\n\nc\n(:x:)\n`), [['x', 3]], block);
  }
  // Each list item up to its own last line: a * list then a # list, two items of one list, a nested item.
  for (const next of ['# b (:x:)', '* b (:x:)', '** b (:x:)']) {
    assert.deepEqual(fromPmWiki(`[=a\n\n* (:x:)=]\n${next}\n`).notices.map((n) => [n.name, n.line, n.count]), [['x', 3, 2]], next);
  }
});

test('an unsafe address, or a page or image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromPmWiki('[[javascript:alert(1)|bad]] [[Attach:../secret.pdf|up]] Attach:../x.png"out" [[Attach:/etc/x.pdf|root]]\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(strings(doc.blocks[0]).join(''), 'bad up out root');
});

test('a [ or ] next to [= =] is text, and an address after _ is still read', () => {
  const words = (src) => fromPmWiki(src).doc.blocks;
  assert.deepEqual(words('[=[https://example.com/a.png]=]\n'), [{ type: 'paragraph', content: [{ type: 'text', value: '[https://example.com/a.png]' }] }]);
  assert.deepEqual(words('_[=https://example.com/a.png=]\n'), [{ type: 'paragraph', content: [{ type: 'text', value: '_https://example.com/a.png' }] }]);
  // Why the writer escapes both: unescaped, [[= =]] reads as a link and _https:// as an image.
  assert.equal(words('[[=https://example.com/a.png=]]\n')[0].content[0].type, 'link');
  assert.deepEqual(words('_https://example.com/a.png\n')[1], { type: 'image', src: 'https://example.com/a.png' });
});

test('Attach: inside [= =] is text; bare, it is read as an image or a file link', () => {
  const words = (src) => fromPmWiki(src).doc.blocks;
  assert.deepEqual(words('See [=Attach:a.png=]\n'), [{ type: 'paragraph', content: [{ type: 'text', value: 'See Attach:a.png' }] }]);
  assert.deepEqual(words('[=[Attach:a.png]=]\n'), [{ type: 'paragraph', content: [{ type: 'text', value: '[Attach:a.png]' }] }]);
  assert.deepEqual(words('_[=Attach:notes.txt=]\n'), [{ type: 'paragraph', content: [{ type: 'text', value: '_Attach:notes.txt' }] }]);
  // Why the writer escapes it: unescaped, Attach:a.png after a space, [ or _ is an image, Attach:notes.txt a link.
  assert.deepEqual(words('See Attach:a.png\n')[1], { type: 'image', src: 'a.png' });
  assert.deepEqual(words('[Attach:a.png]\n')[1], { type: 'image', src: 'a.png' });
  assert.deepEqual(words('_Attach:a.png\n')[1], { type: 'image', src: 'a.png' });
  assert.equal(words('Attach:notes.txt\n')[0].content[0].type, 'link');
});

test('{ } < > in the page stay text, as written', () => {
  const { doc } = fromPmWiki("(:title <b>{x}</b>:)\n! <i>{h}</i>\n\nA { brace } and <script>alert(1)</script> and '''<i>'''.\n\n||{y}||<z>||\n");
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, '<b>{x}</b>');
  assert.deepEqual(doc.blocks[0].content, [t('<i>{h}</i>')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <script>alert(1)</script> and '), { type: 'strong', children: [t('<i>')] }, t('.')]);
  assert.deepEqual(doc.blocks[2].rows, [[[t('{y}')], [t('<z>')]]]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
  assert.deepEqual(format.ends, ['pmwiki']);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list markers', `${'*'.repeat(60_000)} top\n${Array.from({ length: 60_000 }, (_, i) => `${'*'.repeat(1 + (i % 100))} word`).join('\n')}`, { budget: 2_000_000 }, 'word'],
    ["100,000 unclosed ''' runs", `${"'''word ".repeat(50_000)}\n\n${"'''word\n\n".repeat(50_000)}`, { budget: 500_000 }, 'word'],
    ['an unclosed [@ of 1 MB', `[@\n${'some code here\n'.repeat(70_000)}`, { budget: 500_000 }, 'some code here'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromPmWiki(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ["''a ", "'''a ", '[[a ', '[[a [=]]=] ', '[@a ', '[=a ', '[=\\\\\n', '\\\\\n', '@@a ', '{+a ', '{-a ', '(:a ', 'Attach:', 'http:// ', '||[[', '[@\n', ':a\n', "'"]) {
    const { doc } = underBudget(1000, () => fromPmWiki(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('a line of many [= =] and [@ @] reads in linear time, its words and its notice lines as before', () => {
  // Each literal counts the line breaks it holds; a search for \n that ran on past it read the rest of the
  // line once per literal, and 2 MB of [=a=] took seconds.
  const many = 400_000;
  const { doc } = underBudget(500, () => fromPmWiki('[=a=]'.repeat(many)));
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('a'.repeat(many))] }]);
  const code = underBudget(500, () => fromPmWiki('[@a@]'.repeat(many))).doc;
  assert.equal(validate(code).ok, true);
  assert.deepEqual(code.blocks, [{ type: 'paragraph', content: Array.from({ length: many }, () => ({ type: 'code', value: 'a' })) }]);
  // toPmWiki escapes each run of marks in [= =]: its page of punctuation reads back as written.
  const words = '-,>'.repeat(300_000);
  const written = toPmWiki({ blocks: [{ type: 'paragraph', content: [t(words)] }] });
  const back = underBudget(500, () => fromPmWiki(written)).doc;
  assert.equal(validate(back).ok, true);
  assert.deepEqual(back.blocks, [{ type: 'paragraph', content: [t(words)] }]);
  // The breaks inside a literal still count: the directive after them is on line 4.
  const { notices } = fromPmWiki(`${'[=a=]'.repeat(many)}[=b\nc=] [@d\ne@]\n(:x:)\n`);
  assert.deepEqual(notices.map((n) => [n.name, n.line]), [['x', 4]]);
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '!', '!!!!!!!', '*', '#', ':', '::', '||', '||||', '||!||', '[@', '@]', '[[]]', '[[|]]', '[[->]]', '(::)', '(:title:)', '----', '->', ' ', "''", "'''''", 'http://', '[[#]]', 'Attach:', 'Attach:x.png""', '\\', '\\\\', '\\\n', '\\\\\n', '* \\\\\n', '||\\\\\n||']) {
    assert.equal(validate(fromPmWiki(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});

test('[==] is the empty separator: read as nothing between marks, in links, tables and lines, never in a literal', () => {
  const p = (...content) => ({ type: 'paragraph', content });
  const strong = (...children) => ({ type: 'strong', children });
  const em = (...children) => ({ type: 'em', children });
  const cases = [
    ["'''a'''[==]''b''", [p(strong(t('a')), em(t('b')))]],
    ["'''''a'''''[==]'''b'''", [p(strong(em(t('a'))), strong(t('b')))]],
    ['@@a@@[==]@@b@@', [p({ type: 'code', value: 'a' }, { type: 'code', value: 'b' })]],
    ["{+[==]''x''[==]+}", [p({ type: 'underline', children: [em(t('x'))] })]],
    ["{-[==]'''x'''[==]-}", [p({ type: 'strikethrough', children: [strong(t('x'))] })]],
    ['a[==]b', [p(t('ab'))]],
    ['a [==] b', [p(t('a  b'))]],
    ['[==]', []],
    ['[==]\n\nnext', [p(t('next'))]],
    ['[==]* not an item', [p(t('* not an item'))]],
    ["! '''a'''[==]''b''", [{ type: 'heading', level: 1, content: [strong(t('a')), em(t('b'))] }]],
    ["[[https://example.com/x|'''a'''[==]''b'']]", [p({ type: 'link', href: 'https://example.com/x', children: [strong(t('a')), em(t('b'))] })]],
    ['[[https://example.com/a[==]b]]', [p(link('https://example.com/ab', 'https://example.com/ab'))]],
    ['[[https://example.com/a[==]b | go]]', [p(link('https://example.com/ab', 'go'))]],
    ['[[Camp[==]Site]]', [p(link('./campsite.json', 'CampSite'))]],
    ["||'''a'''[==]''b''||c[==]d||", [{ type: 'table', rows: [[[strong(t('a')), em(t('b'))], [t('cd')]]] }]],
    // Inside a literal it is the literal's words: [=[= then =], and [@[==]@] code as written.
    ['[=[==]=]', [p(t('[==]'))]],
    ['[@[==]@]', [p({ type: 'code', value: '[==]' })]],
    ['[@a [==] b@]', [p({ type: 'code', value: 'a [==] b' })]],
    ['[[https://example.com/x|[@[==]@]]]', [p({ type: 'link', href: 'https://example.com/x', children: [{ type: 'code', value: '[==]' }] })]],
    ['[@\n[==]\n@]', [{ type: 'code', value: '[==]' }]],
    // An empty [@@] or @@@@ is no separator: its characters stay.
    ['a[@@]b', [p(t('a[@@]b'))]],
    ['a@@@@b', [p(t('a@@@@b'))]],
  ];
  for (const [source, blocks] of cases) {
    const { doc } = fromPmWiki(source);
    assert.equal(validate(doc).ok, true, source);
    assert.deepEqual(doc.blocks, blocks, source);
  }
  // [[words -> target]]: the words read [==] as nothing, the target too.
  const arrow = fromPmWiki("[[''a''[==]'''b''' -> https://example.com/a[==]b]]").doc;
  assert.equal(validate(arrow).ok, true);
  assert.deepEqual(arrow.blocks, [p({ type: 'link', href: 'https://example.com/ab', children: [em(t('a')), strong(t('b'))] })]);
  // Outside a literal no [==], and no stand-in for one, is left in any address or word.
  for (const [source] of cases.filter(([s]) => !s.includes('[@') && !s.startsWith('[=['))) {
    for (const s of strings(fromPmWiki(source).doc)) assert.ok(!s.includes('[==]') && !/[\x00-\x09\x0b-\x1f]/.test(s), `${source}: ${JSON.stringify(s)}`);
  }
});

test('[==] runs read in linear time', () => {
  const many = 200_000;
  const runs = [
    ['[==]'.repeat(many), []],
    [`a${'[==]'.repeat(many)}b`, [{ type: 'paragraph', content: [t('ab')] }]],
    ["'''a'''[==]".repeat(many), null],
    [`[[https://example.com/${'[==]'.repeat(many)}x]]`, [{ type: 'paragraph', content: [link('https://example.com/x', 'https://example.com/x')] }]],
    [`||${'[==]'.repeat(many)}||`, null],
    [`{+${'[==]'.repeat(many)}x+}`, [{ type: 'paragraph', content: [{ type: 'underline', children: [t('x')] }] }]],
  ];
  for (const [source, blocks] of runs) {
    const { doc } = underBudget(500, () => fromPmWiki(source));
    assert.equal(validate(doc).ok, true, source.slice(0, 20));
    if (blocks) assert.deepEqual(doc.blocks, blocks, source.slice(0, 20));
    for (const s of strings(doc)) assert.ok(!s.includes('[==]'), source.slice(0, 20));
  }
});

test('@@code@@ reads each [= =] and [@ @] in it as its words, so code toPmWiki writes reads back as written', () => {
  const code = (value) => ({ type: 'code', value });
  // toPmWiki wraps the markup in code in [= =]; PmWiki keeps those before it reads the @@, as words.
  for (const value of ['a|b', '<div>', 'x % y', 'a@@b', 'x[=y', 'a@]b', '{a}', 'a ~ b \\ c', '[@x@]', 'a=]b']) {
    const written = toPmWiki({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value, marks: ['code'] }] }] });
    assert.deepEqual(fromPmWiki(written).doc.blocks, [{ type: 'paragraph', content: [code(value)] }], `${value} as ${written}`);
  }
  const cases = [
    ['@@a[=|=]b@@', [code('a|b')]],
    ['@@a[=@@=]b@@ c', [code('a@@b'), t(' c')]],
    ['@@a[@x@]b@@', [code('axb')]],
    ['@@a[==]b@@', [code('ab')]],
    // An unclosed [= is its characters; [@ @] alone stays code as written.
    ['@@a[=b@@', [code('a[=b')]],
    ['[@a[=|=]b@]', [code('a[=|=]b')]],
    // With no @@ outside the literals to end it, @@ is its characters and each literal is read as before.
    ['@@x [@a@] [@b@@c@]', [t('@@x '), code('a'), t(' '), code('b@@c')]],
    ['@@x [=a=] [@b@@c@] @@y@@', [code('x a b@@c '), t('y@@')]],
    ['@@x [=a@@=] y', [t('@@x a@@ y')]],
  ];
  for (const [source, content] of cases) assert.deepEqual(fromPmWiki(source).doc.blocks, [{ type: 'paragraph', content }], source);
});

test('@@code@@ with many [= =] or open [ in it reads in linear time', () => {
  const many = 200_000;
  const runs = [
    [`@@${'a[=|=]'.repeat(many)}@@`, [{ type: 'code', value: 'a|'.repeat(many) }]],
    [`@@${'[='.repeat(many)}@@`, null],
    ['@@[[@@'.repeat(many), null],
    [`${'@@['.repeat(many)}`, null],
    [`@@${'[=a=]'.repeat(many)}@@`, [{ type: 'code', value: 'a'.repeat(many) }]],
    [`@@x ${'[@a@]'.repeat(many)}`, null],
    [`${'@@[@a@]'.repeat(many)}`, null],
  ];
  for (const [source, content] of runs) {
    const { doc } = underBudget(500, () => fromPmWiki(source));
    assert.equal(validate(doc).ok, true, source.slice(0, 20));
    if (content) assert.deepEqual(doc.blocks, [{ type: 'paragraph', content }], source.slice(0, 20));
  }
});

test("a table row with no || at its end keeps its last cell; a line of table attributes is still left out", () => {
  const read = (page) => {
    const { doc, notices } = importText('Page.pmwiki', page);
    assert.equal(validate(doc).ok, true, page);
    assert.deepEqual(notices, [], page);
    return doc.blocks;
  };
  assert.deepEqual(read('||border=1\n||!Name ||!Age ||\n||Kari ||42\n'), [{ type: 'table', head: [[t('Name')], [t('Age')]], rows: [[[t('Kari')], [t('42')]]] }]);
  assert.deepEqual(read('||!Name ||in full\n||Kari ||N. ||\n'), [{ type: 'table', head: [[t('Name')], [t('in full')]], rows: [[[t('Kari')], [t('N.')]]] }]);
});
