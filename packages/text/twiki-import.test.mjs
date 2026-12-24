// SPDX-License-Identifier: Apache-2.0
// fromTWiki: a TWiki or Foswiki topic reads as a doc, its addresses pass safeUrl, macros are never expanded,
// the words of the topic stay words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { format } from './formats/twiki.js';
import { fromTWiki } from './twiki-import.js';

const t = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [t(words)] });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const TOPIC = `%META:TOPICINFO{author="ProjectContributor" date="1"}%
---+!! Field guide
%TOC%
---++ Gear

*Bold _and italic_ done* and [[https://example.com/b][the site]], [[CampSite]], [[Trips.Summer][summer]], WikiWord and !NoLink, https://example.com/a.
=mono= ==bold mono== __both__ and %SEARCH{"tent" web="%WEB%" format="{a}"}% then %SEARCH%.

   * one
      * two
      1. three
   * four

   $ Tent: a place to sleep
   $ Pegs: hold it down

| *Name* | *Count* |
| beans | [[Pack][4]] |

<verbatim>
print("{x}") *not bold*
</verbatim>

---
%META:TOPICPARENT{name="WebHome"}%
`;

test('a topic reads as headings, every mark, each link form, nested lists, definitions, a table, code, a divider and contents', () => {
  const { doc, notices } = fromTWiki(TOPIC);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'toc', 'heading', 'paragraph', 'list', 'list', 'table', 'code', 'divider']);
  const [h1, , h2, para, list, terms, table, code] = doc.blocks;
  assert.deepEqual([h1, h2], [{ type: 'heading', level: 1, content: [t('Field guide')] }, { type: 'heading', level: 2, content: [t('Gear')] }]);
  assert.deepEqual(para.content, [
    { type: 'strong', children: [t('Bold '), { type: 'em', children: [t('and italic')] }, t(' done')] },
    t(' and '),
    link('https://example.com/b', 'the site'),
    t(', '),
    link('./campsite.json', 'CampSite'),
    t(', '),
    link('./trips-summer.json', 'summer'),
    t(', WikiWord and NoLink, '),
    link('https://example.com/a', 'https://example.com/a'),
    t('. '),
    { type: 'code', value: 'mono' },
    t(' '),
    { type: 'strong', children: [{ type: 'code', value: 'bold mono' }] },
    t(' '),
    { type: 'strong', children: [{ type: 'em', children: [t('both')] }] },
    t(' and SEARCH then SEARCH.'),
  ]);
  assert.equal(list.ordered, false);
  assert.deepEqual(list.items.map((i) => (Array.isArray(i) ? i : i.content)), [[t('one')], [t('four')]]);
  assert.deepEqual(list.items[0].children.map((l) => [l.ordered, l.items]), [[false, [[t('two')]]], [true, [[t('three')]]]]);
  assert.deepEqual(terms.items, [[{ type: 'strong', children: [t('Tent')] }, t(': a place to sleep')], [{ type: 'strong', children: [t('Pegs')] }, t(': hold it down')]]);
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [link('./pack.json', '4')]]] });
  assert.deepEqual(code, { type: 'code', value: 'print("{x}") *not bold*' });
  const words = strings(doc).join(' ');
  for (const gone of ['META', 'ProjectContributor', 'WebHome', 'tent', '%WEB%', '{a}']) assert.equal(words.includes(gone), false, `${gone} is left out, never expanded`);
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.name, n.count]), [['twiki_macro_kept', 'twiki', 'SEARCH', 2]]);
});

test('an unsafe address is kept as words, never a link', () => {
  const { doc } = fromTWiki('[[javascript:alert(1)][bad]] [[data:text/html,x][worse]]\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(strings(doc.blocks[0]).join(''), 'bad worse');
});

test('{ } < > in the topic stay text, as written', () => {
  const { doc } = fromTWiki('---+ <i>{h}</i>\n\nA { brace } and <script>alert(1)</script> and *<i>*.\n\n| {y} | <z> |\n');
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks[0].content, [t('<i>{h}</i>')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <script>alert(1)</script> and '), { type: 'strong', children: [t('<i>')] }, t('.')]);
  assert.deepEqual(doc.blocks[2].rows, [[[t('{y}')], [t('<z>')]]]);
});

test('a *bold* cell outside a head row stays strong, and *a* and *b* is two marks, never a head cell', () => {
  const strong = (...children) => ({ type: 'strong', children });
  const read = (s) => {
    const { doc, notices } = fromTWiki(s);
    assert.equal(validate(doc).ok, true, s);
    assert.deepEqual(notices, [], s);
    return doc.blocks;
  };
  // A first row with one plain cell is no head: its *Name* and the body's *important* keep their strong.
  assert.deepEqual(read('| *Name* | Value |\n| Alice | *important* |\n'), [
    { type: 'table', rows: [[[strong(t('Name'))], [t('Value')]], [[t('Alice')], [strong(t('important'))]]] },
  ]);
  // Two marks in one cell are two marks, never one head cell with its outer * cut off.
  assert.deepEqual(read('| *x* and *y* | *z* |\n| a | b |\n'), [
    { type: 'table', rows: [[[strong(t('x')), t(' and '), strong(t('y'))], [strong(t('z'))]], [[t('a')], [t('b')]]] },
  ]);
  // A head row gives its words; a *bold* body cell, an address in a head cell and adjacent marks stay as written.
  assert.deepEqual(read('| *see https://example.com/a_b* | *Count* |\n| *beans* | =4= *x* |\n| snake_case_name | *a*, _b_ |\n'), [
    {
      type: 'table',
      head: [[t('see '), link('https://example.com/a_b', 'https://example.com/a_b')], [t('Count')]],
      rows: [
        [[strong(t('beans'))], [{ type: 'code', value: '4' }, t(' '), strong(t('x'))]],
        [[t('snake_case_name')], [strong(t('a')), t(', '), { type: 'em', children: [t('b')] }]],
      ],
    },
  ]);
  // Repeated openers and closers in cells read in linear time.
  for (const row of [`| ${'*a* *'.repeat(60_000)} |`, '| *a '.repeat(60_000), `| ${'*'.repeat(300_000)} |`, Array.from({ length: 20_000 }, () => '| *a* and *b* | *c* |').join('\n')]) {
    const { doc } = underBudget(1000, () => fromTWiki(`${row}\n`, { budget: 1e9 }));
    assert.equal(validate(doc).ok, true);
  }
  // A table past the budget is its source as words, every * where it was, and ends on the budget notice.
  const rows = Array.from({ length: 200 }, (_, i) => `| *r${i}* and *s${i}* | ${i} |`);
  const { doc, notices } = fromTWiki(`| *Name* | *Count* |\n${rows.join('\n')}\n`, { budget: 5_000 });
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t(`| *Name* | *Count* | ${rows.join(' ')}`)] }]);
  assert.deepEqual(notices.map((n) => n.code), ['import_work_spent']);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
  assert.deepEqual(format.ends, ['twiki', 'foswiki']);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list indents', Array.from({ length: 60_000 }, (_, i) => `${'   '.repeat(1 + (i % 100))}* word`).join('\n'), { budget: 2_000_000 }, 'word'],
    ['100,000 unclosed * runs', `${'*word '.repeat(50_000)}\n\n${'*word\n\n'.repeat(50_000)}`, { budget: 500_000 }, 'word'],
    ['20,000 nested %MACRO{ braces', Array.from({ length: 20_000 }, () => '%MACRO{ word').join('\n'), { budget: 300_000 }, 'word'],
    ['an unclosed <verbatim> of 1 MB', `<verbatim>\n${'some code here\n'.repeat(70_000)}`, { budget: 500_000 }, 'some code here'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromTWiki(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ['*a ', '_a ', '=a ', '==a ', '__a ', '[[a ', '%MACRO{ ', '%A{%B{ ', '!a', 'http:// ', '|[[', '<verbatim>\n', '   * a\n', '   $ a:\n', '---+ ']) {
    const { doc } = underBudget(1000, () => fromTWiki(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test("a mark's words are read beside the mark, so a run of _ or *_ is one mark or words, read in linear time", () => {
  // As TWiki reads them: a mark right inside a mark has the mark, not a space, before it, so it opens nothing.
  assert.deepEqual(fromTWiki('____x____').doc.blocks, [{ type: 'paragraph', content: [{ type: 'strong', children: [{ type: 'em', children: [t('__x__')] }] }] }]);
  assert.deepEqual(fromTWiki('*_a_*').doc.blocks, [{ type: 'paragraph', content: [{ type: 'strong', children: [t('_a_')] }] }]);
  assert.deepEqual(fromTWiki('*a _b_ c*').doc.blocks, [{ type: 'paragraph', content: [{ type: 'strong', children: [t('a '), { type: 'em', children: [t('b')] }, t(' c')] }] }]);
  // Read again at each level, a run nested a mark per level to the depth limit and cost a square.
  for (const [input, mark] of [['_'.repeat(200_000), '__'], [`${'*_'.repeat(100_000)}*`, '*'], [`${'__*'.repeat(60_000)}__`, '__']]) {
    const { doc, notices } = underBudget(200, () => fromTWiki(input, { budget: 1e9 }));
    assert.deepEqual(notices, [], input.slice(0, 4));
    assert.equal(validate(doc).ok, true, input.slice(0, 4));
    assert.equal(strings(doc).join(''), input.slice(mark.length, -mark.length), input.slice(0, 4));
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '---+', '---++++++++', '---', '*', '**', '***', '_', '=', '==', '|', '||', '| * |', '[[]]', '[[][]]', '%', '%%', '%A{', '%A{}%', '%META:X{}%', '%TOC%', '<verbatim>', '<pre></pre>', '   *', '   $ :', '!', 'http://']) {
    assert.equal(validate(fromTWiki(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});

/** The blocks the import command reads from a topic, valid. */
const imported = (topic) => {
  const { doc, notices } = importText('Topic.twiki', topic);
  assert.equal(validate(doc).ok, true, topic);
  assert.deepEqual(notices, [], topic);
  return doc.blocks;
};

test("a table row with no | at its end keeps its last cell, and words after a head row's last | leave it the head", () => {
  assert.deepEqual(imported('| *Name* | *Age* |\n| Kari | 42\n| Ola\n'), [{ type: 'table', head: [[t('Name')], [t('Age')]], rows: [[[t('Kari')], [t('42')]], [[t('Ola')], []]] }]);
  assert.deepEqual(imported('| *Name* | *Age*\n| Kari | 42 |\n'), [{ type: 'table', head: [[t('Name')], [t('Age')]], rows: [[[t('Kari')], [t('42')]]] }]);
  assert.deepEqual(imported('| *Name* | in full\n| Kari | N. |\n'), [{ type: 'table', head: [[t('Name')], [t('in full')]], rows: [[[t('Kari')], [t('N.')]]] }]);
});

test('words after </verbatim> or </pre> on its line are kept, and a run of <pre></pre> on one line reads in linear time', () => {
  const code = (value) => ({ type: 'code', value });
  const p = (value) => ({ type: 'paragraph', content: [t(value)] });
  assert.deepEqual(imported('<verbatim>a</verbatim> and more\n'), [code('a'), p('and more')]);
  assert.deepEqual(imported('<pre>\nx\n</pre> the end\n\nnext\n'), [code('x'), p('the end'), p('next')]);
  assert.deepEqual(imported('<pre>a</pre> <verbatim>b</verbatim>\n'), [code('a'), code('b')]);
  const { doc } = underBudget(1000, () => fromTWiki('<pre>a</pre>'.repeat(20_000)));
  assert.equal(doc.blocks.length, 20_000);
});
