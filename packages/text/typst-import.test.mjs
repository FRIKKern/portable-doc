// SPDX-License-Identifier: Apache-2.0
// fromTypst reads a Typst paper or report (typst-import.js) without running it: a report's blocks, code kept
// as words with a notice per kind, what toTypst writes of every shared case read back with its words, and
// hostile inputs cut by the work meter in well under a second.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { importText } from '../cli/commands/import.js';
import { fromTypst, toPlainText, toTypst } from './index.js';

const t = (value) => ({ type: 'text', value });
const REPORT = [
  '#set document(title: "Field Report", author: ("Ada", "Lin"))',
  '',
  '= Introduction <intro>',
  '',
  'Some *strong*, _emph_ and `raw` words, #link("https://example.com")[a link] and \\#4.',
  'A claim.#footnote[The source.]',
  '',
  '== Method <method>',
  '',
  '- ☒ pack',
  '  - ☐ water',
  '',
  '/ Term: The meaning',
  '',
  '#table(',
  '  columns: 2,',
  '  table.header([Name], [Value]),',
  '  [a], [*1*],',
  ')',
  '',
  '```py',
  'print("hi")',
  '```',
  '',
  'Inline $x^2$ maths.',
  '',
  '$ sum_(i=1)^n i $',
  '',
  '#figure(image("img/plot.png"), caption: [A plot])',
  '',
].join('\n');

test('a report reads to its title, author, headings with labels, marks, lists, tables, code, maths, figure and footnote', () => {
  const { doc, notices } = fromTypst(REPORT);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc, {
    title: 'Field Report',
    meta: { author: ['Ada', 'Lin'] },
    blocks: [
      { type: 'heading', level: 1, id: 'intro', content: [t('Introduction')] },
      {
        type: 'paragraph',
        content: [
          t('Some '), { type: 'strong', children: [t('strong')] }, t(', '), { type: 'em', children: [t('emph')] }, t(' and '), { type: 'code', value: 'raw' },
          t(' words, '), { type: 'link', href: 'https://example.com', children: [t('a link')] }, t(' and #4. A claim.[1]'),
        ],
      },
      { type: 'heading', level: 2, id: 'method', content: [t('Method')] },
      {
        type: 'list', ordered: false, task: true,
        items: [{ content: [t('pack')], checked: true, children: [{ type: 'list', ordered: false, task: true, items: [{ content: [t('water')], checked: false }] }] }],
      },
      { type: 'table', rows: [[[t('Term')], [t('The meaning')]]] },
      { type: 'table', head: [[t('Name')], [t('Value')]], rows: [[[t('a')], [{ type: 'strong', children: [t('1')] }]]] },
      { type: 'code', value: 'print("hi")', lang: 'py' },
      { type: 'paragraph', content: [t('Inline '), { type: 'code', value: 'x^2' }, t(' maths.')] },
      { type: 'equation', tex: 'sum_(i=1)^n i', display: true },
      { type: 'figure', child: { type: 'image', src: 'img/plot.png', alt: 'A plot' }, caption: 'A plot' },
      { type: 'footnote', notes: [{ text: 'The source.' }] },
    ],
  });
  assert.deepEqual(notices.map((n) => n.code), ['typst_math_kept']);
  assert.equal(importText('paper.typ', REPORT).doc.title, 'Field Report');
});

test('#include, #import, #eval and #let are never run: their content words stay, one notice per kind; an outside image is left out', () => {
  const { doc, notices } = fromTypst('#include "x.typ"\n#import "lib.typ": a\n#eval("1 + 1")\n#let note = [Kept words]\n#let more = [More]\n\n#image("/etc/x.png")\n');
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('Kept words')] }, { type: 'paragraph', content: [t('More')] }]);
  assert.deepEqual(notices.map((n) => n.kind ?? n.code), ['include', 'import', 'eval', 'let', 'typst_image_dropped']);
  // The reader reads no file and fetches nothing: it imports no Node module and calls no fetch.
  const source = fs.readFileSync(new URL('typst-import.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from 'node:|\bfetch\(|\bimport\(|\brequire\(/);
});

const words = (s) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
test('what toTypst writes of every shared case imports back valid, with every word it wrote', async () => {
  const lost = [];
  for (const { name, blocks } of await fixtureCases()) {
    const typst = toTypst({ blocks });
    const { doc } = fromTypst(typst);
    assert.ok(validate(doc).ok, name);
    // The words toTypst wrote: its maths is Typst's, so only the plain words both hold are held to it.
    const written = words(typst);
    const got = words(`${toPlainText(doc.blocks)} ${doc.title ?? ''}`);
    for (const w of words(toPlainText(blocks))) if (written.has(w) && !got.has(w)) lost.push(`${name}: ${w}`);
  }
  assert.deepEqual(lost, []);
});

test('60,000 nested content blocks, an unclosed ``` of 1 MB and a #table of 10 million cells end with the budget notice, each under 1 s', () => {
  const hostile = {
    nested: `${'#['.repeat(60_000)}x${']'.repeat(60_000)}`,
    fence: `\`\`\`py\n${'x = 1 + 2 # a line of code\n'.repeat(40_000)}`,
    table: '#table(columns: 10000000, [a], [b])',
  };
  for (const [name, text] of Object.entries(hostile)) {
    for (const limits of [undefined, { budget: 1_000_000 }]) {
      const { doc, notices } = underBudget(1000, () => fromTypst(text, limits));
      assert.ok(validate(doc).ok, name);
      if (limits || name !== 'fence') assert.equal(notices.at(-1).code, 'import_work_spent', name);
    }
  }
  // Under the default budget the 1 MB of code is read whole, as code.
  assert.equal(fromTypst(hostile.fence).doc.blocks[0].type, 'code');
});

test('a heading label after a long run of spaces and an address ending in a long run of dots read in linear time, exact', () => {
  const strong = (value) => ({ type: 'strong', children: [t(value)] });
  const link = (href) => ({ type: 'link', href, children: [t(href)] });
  // The label opens at the line's last <, the spaces before it are not the heading's; the . , ; : ! ? ' an
  // address ends with end the sentence, not the address.
  assert.deepEqual(fromTypst('= A    *b*  \t<x>\n\n== C <y> d\n\nGo to https://example.com/a.b.c... or https://x.org/?q=1!\n').doc, {
    blocks: [
      { type: 'heading', level: 1, id: 'x', content: [t('A    '), strong('b')] },
      { type: 'heading', level: 2, content: [t('C  d')] },
      { type: 'paragraph', content: [t('Go to '), link('https://example.com/a.b.c'), t('... or '), link('https://x.org/?q=1'), t('!')] },
    ],
  });
  // Every mark, a link, an address, and odd and even runs of \ in prose and code read back as toTypst wrote them.
  const doc = [
    { type: 'heading', level: 2, id: 'soil-1', content: [t('Dug '), strong('deep'), t(' a\\ b\\\\ c')] },
    {
      type: 'paragraph',
      content: [
        t('See https://example.com/a...b... then '), strong('bold'), t(', '), { type: 'em', children: [t('it')] }, t(', '),
        { type: 'strikethrough', children: [t('gone')] }, t(', '), { type: 'underline', children: [t('under')] }, t(', '),
        { type: 'code', value: 'x\\y' }, t(', '), { type: 'link', href: 'https://example.com/a.b', children: [t('site')] }, t(' and 2^3 a_1 \\ \\\\ end.'),
      ],
    },
    { type: 'code', value: 'a\n\n\nb', lang: 'py' },
  ];
  assert.deepEqual(fromTypst(toTypst(doc)).doc, { blocks: doc });
  // A regex anchored at the end tried each run of spaces or dots again: 80,000 took seconds.
  const n = 200_000;
  const hostile = {
    heading: `= a${' '.repeat(n)}b <x>\n`,
    tabs: `= a${' \t'.repeat(n / 2)}b\n`,
    address: `https://a${'.'.repeat(n)}b`,
  };
  for (const [name, text] of Object.entries(hostile)) {
    const { doc: got, notices } = underBudget(200, () => fromTypst(text));
    assert.ok(validate(got).ok, name);
    assert.deepEqual(notices, [], name);
  }
  assert.deepEqual(fromTypst(hostile.heading).doc.blocks[0], { type: 'heading', level: 1, id: 'x', content: [t(`a${' '.repeat(n)}b`)] });
  assert.equal(fromTypst(hostile.address).doc.blocks[0].content[0].href, `https://a${'.'.repeat(n)}b`);
  // Under a budget too small for it, the heading ends with the budget's notice and keeps its words.
  const cut = fromTypst(`= *a*\n\n${hostile.heading}`, { budget: 1000 });
  assert.equal(cut.notices.at(-1).code, 'import_work_spent');
  assert.ok(validate(cut.doc).ok);
  assert.deepEqual(cut.doc.blocks, [{ type: 'heading', level: 1, content: [strong('a')] }, { type: 'paragraph', content: [t('= a b <x>')] }]);
});

test('inline code keeps the link and marks round it, and empty code parts no words', () => {
  const code = (value) => ({ type: 'code', value });
  const link = (href, ...children) => ({ type: 'link', href, children });
  const mark = (type, ...children) => ({ type, children });
  // What toTypst writes of code in a link, in strong, em, strike and underline reads back as it was: the
  // code piece took no marks, so #link("u")[`x`] lost its link and *`x`* its strong.
  const doc = [
    { type: 'paragraph', content: [t('Call '), link('https://example.com/api', code('fetch()')), t(' first.')] },
    { type: 'paragraph', content: [mark('strong', code('a_b')), t(' and '), mark('em', code('c*d')), t(' then '), mark('strikethrough', code('old'))] },
    { type: 'paragraph', content: [mark('underline', code('u')), t(' and '), link('https://example.com/', mark('strong', code('x')))] },
    { type: 'heading', level: 2, content: [t('See '), link('https://example.com/h', code('h()'))] },
  ];
  const typst = toTypst(doc);
  assert.match(typst, /#link\("https:\/\/example\.com\/api"\)\[`fetch\(\)`\]/);
  assert.deepEqual(fromTypst(typst).doc, { blocks: doc });
  // #raw("…") and $…$ keep them too, and a link round code and words links each.
  assert.deepEqual(fromTypst('*#raw("x")* _$y^2$_ #link("https://example.com")[`z` w]\n').doc.blocks, [
    {
      type: 'paragraph',
      content: [mark('strong', code('x')), t(' '), mark('em', code('y^2')), t(' '), link('https://example.com', code('z')), link('https://example.com', t(' w'))],
    },
  ]);
  // Empty code holds no words: the text on each side of it is one run, none of it lost.
  assert.deepEqual(fromTypst('a #raw("") b $$ c\n\n*d #raw("") e*\n').doc.blocks, [
    { type: 'paragraph', content: [t('a  b  c')] },
    { type: 'paragraph', content: [mark('strong', t('d  e'))] },
  ]);
});

test('a heading whose words end in <word> reads back with them, as an escaped < opens no label', () => {
  // toTypst writes a heading's own <b> as \<b>; the label was read from the line's last < with no look at
  // the \ before it, so the words lost <b> and the heading took b as its id.
  const doc = [
    { type: 'heading', level: 2, content: [t('Use <b>')] },
    { type: 'heading', level: 2, id: 'tags', content: [t('Tags <em> and <strong>')] },
    { type: 'heading', level: 3, content: [t('a\\<b>')] },
  ];
  const typst = toTypst(doc);
  assert.match(typst, /^== Use \\<b>$/m);
  assert.deepEqual(fromTypst(typst).doc, { blocks: doc });
  // An odd run of \ escapes the <; an even run is escaped \ and the < opens a label.
  assert.deepEqual(fromTypst('= a \\<x>\n\n= b \\\\\\<y>\n\n= c \\\\ <z>\n').doc.blocks, [
    { type: 'heading', level: 1, content: [t('a <x>')] },
    { type: 'heading', level: 1, content: [t('b \\<y>')] },
    { type: 'heading', level: 1, id: 'z', content: [t('c \\')] },
  ]);
  // The run of \ is walked once: a long one reads in linear time.
  const n = 200_000;
  const { doc: got, notices } = underBudget(200, () => fromTypst(`= a${'\\'.repeat(n)}<x>\n`));
  assert.ok(validate(got).ok);
  assert.deepEqual(notices, []);
  assert.deepEqual(got.blocks[0], { type: 'heading', level: 1, id: 'x', content: [t(`a${'\\'.repeat(n / 2)}`)] });
});

test('an item holding a paragraph and a list, or code with item lines, reads back with them in order', () => {
  // An item line after an item's paragraph started a list before that paragraph, and code holding - or +
  // lines read them as lists; a line indented past a list's parent item, not its own, closed the whole list.
  const p = (value) => ({ type: 'paragraph', content: [t(value)] });
  const ul = (...items) => ({ type: 'list', ordered: false, items: items.map((value) => ({ content: [t(value)] })) });
  const doc = [
    { type: 'list', ordered: false, items: [{ content: [t('a')], children: [p('first'), ul('x')] }] },
    { type: 'paragraph', content: [t('Code:')] },
    { type: 'list', ordered: false, items: [{ content: [t('b')], children: [{ type: 'code', value: '- z\n+ w' }] }] },
    { type: 'paragraph', content: [t('Then:')] },
    { type: 'list', ordered: true, items: [{ content: [t('c')], children: [ul('y'), p('after'), ul('v')] }, { content: [t('d')] }] },
  ];
  const typst = toTypst(doc);
  assert.equal(typst, '- a\n\n  first\n  - x\n\nCode:\n\n- b\n\n  ```\n  - z\n  + w\n  ```\n\nThen:\n\n+ c\n  - y\n\n  after\n  - v\n+ d\n');
  assert.deepEqual(fromTypst(typst).doc, { blocks: doc });
  // A line under a nested item, as deep as its marker, goes on the item that holds that list.
  assert.deepEqual(fromTypst('- a\n  - x\n  more\n- b\n').doc.blocks, [
    { type: 'list', ordered: false, items: [{ content: [t('a')], children: [ul('x'), p('more')] }, { content: [t('b')] }] },
  ]);
});

test('#super[…] and #sub[…] read back as text marked sup and sub, so H₂O and mc² keep their raised and lowered digits', () => {
  // They were read as plain words: H#sub[2]O came back "H2O" and mc#super[2] "mc2".
  const sup = (value) => ({ type: 'text', value, marks: ['sup'] });
  const sub = (value) => ({ type: 'text', value, marks: ['sub'] });
  const strong = (...children) => ({ type: 'strong', children });
  const read = (typst) => {
    const { doc, notices } = fromTypst(typst);
    assert.ok(validate(doc).ok, typst);
    assert.deepEqual(notices, [], typst);
    return doc.blocks;
  };
  assert.deepEqual(read('H#sub[2]O and mc#super[2]\n'), [{ type: 'paragraph', content: [t('H'), sub('2'), t('O and mc'), sup('2')] }]);
  // Marks and links round them stay, a sub inside a super is the inner one, and an empty one holds no words.
  assert.deepEqual(read('1#super[st] #sub[*\\[i\\]*] #link("https://example.com")[x#sub[n]]\n'), [
    {
      type: 'paragraph',
      content: [t('1'), sup('st'), t(' '), strong(sub('[i]')), t(' '), { type: 'link', href: 'https://example.com', children: [t('x')] }, { type: 'link', href: 'https://example.com', children: [sub('n')] }],
    },
  ]);
  assert.deepEqual(read('#super[a #sub[b] c] d#super[]e\n'), [{ type: 'paragraph', content: [sup('a '), sub('b'), sup(' c'), t(' de')] }]);
  // A long run of them reads in linear time, each its own mark.
  const n = 50_000;
  const { doc: got, notices } = underBudget(200, () => fromTypst(`x${'#super[2]#sub[3]'.repeat(n)}\n`));
  assert.ok(validate(got).ok);
  assert.deepEqual(notices, []);
  assert.equal(got.blocks[0].content.length, 2 * n + 1);
  assert.deepEqual(got.blocks[0].content.slice(0, 3), [t('x'), sup('2'), sub('3')]);
});

test('a / at the end of bold words, or of words before a bold run, is escaped, so no /* opens a comment that eats the rest of the line', () => {
  const S = (value) => ({ type: 'strong', children: [{ type: 'text', value }] });
  const cases = [
    [S('a/')],
    [S('//')],
    [S('a//')],
    [{ type: 'text', value: 'a/', marks: ['strong'] }],
    [{ type: 'text', value: 'a/' }, S('b')],
    [{ type: 'text', value: 'a/' }, S('/b')],
  ];
  for (const run of cases) {
    const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Pack ' }, ...run, { type: 'text', value: ' before noon' }] }] };
    const typst = toTypst(doc);
    assert.doesNotMatch(typst, /(?<!\\)(?:\\\\)*\/\*/, typst);
    const back = fromTypst(typst).doc;
    assert.equal(toPlainText(back).trim(), toPlainText(doc).trim(), typst);
  }
});

test('words ending in / before words opening with / read back with both, and 160,000 such pieces are written in linear time', () => {
  const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'a/' }, { type: 'text', value: '/b', marks: ['em'] }, { type: 'text', value: '/c' }] }] };
  const typst = toTypst(doc);
  assert.doesNotMatch(typst, /(?<!\\)(?:\\\\)*\/[/*]/, typst);
  assert.equal(toPlainText(fromTypst(typst).doc).trim(), toPlainText(doc).trim(), typst);
  const n = 160_000;
  const content = Array.from({ length: n }, (_, i) => (i % 2 ? { type: 'strong', children: [{ type: 'text', value: 'b/' }] } : { type: 'text', value: 'a/' }));
  const big = underBudget(1000, () => toTypst({ blocks: [{ type: 'paragraph', content }] }));
  assert.doesNotMatch(big, /(?<!\\)(?:\\\\)*\/[/*]/);
  assert.equal(big.split('\\/').length - 1, n);
});

test('an empty ** or __ between words leaves one text node: a mark turned off joins the words on each side', () => {
  for (const [src, value] of [
    ['a__b', 'ab'],
    ['p *__* q', 'p  q'],
    ['see ** here', 'see  here'],
  ]) {
    const { doc } = fromTypst(src);
    assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t(value)] }], src);
    assert.ok(validate(doc).ok, src);
  }
  // A mark that is still on keeps its own node.
  assert.deepEqual(fromTypst('a *b* c').doc.blocks, [{ type: 'paragraph', content: [t('a '), { type: 'strong', children: [t('b')] }, t(' c')] }]);
});
