// SPDX-License-Identifier: Apache-2.0
// render --format markua: the Markua writer (markua.js) pins its manuscript form, its one escape, and
// its writer file's row (writers/markua.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromMarkua } from './markua-import.js';
import { keeps, toMarkua, writer } from './writers/markua.js';

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });

const DOC = {
  title: 'Field guide',
  blocks: [
    { type: 'heading', level: 2, content: [t('Getting started')] },
    p(t('Read '), t('this', 'strong'), t(', '), t('then', 'em'), t(' run '), t('npm test', 'code'), t(' and skip '), t('that', 'strike'), t(', see '), t('the site', { type: 'link', href: 'https://example.com/docs' }), t(' and a note[1].')),
    { type: 'figure', caption: 'The map', child: { type: 'image', src: 'images/map.png', alt: 'A map of the park' } },
    { type: 'figure', caption: 'Opening hours', child: { type: 'table', head: ['Day', 'Hours'], rows: [['Monday', '9–5'], ['Sunday', 'closed']] } },
    { type: 'code', lang: 'js', filename: 'app.js', value: 'console.log(1);\n' },
    ...['note', 'warning', 'tip', 'error', 'info', 'peace'].map((tone) => ({ type: 'callout', tone, content: [t(`A ${tone} here.`)] })),
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The rangers' },
    // The spec has no definition-list block: an imported one is a list of terms.
    { type: 'list', ordered: true, items: [{ content: [t('Pack')], children: [{ type: 'list', items: ['Water', 'Map'] }] }, 'Walk'] },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'Seen at dawn.' }] },
  ],
};

const EXPECTED = `# Field guide

## Getting started

Read **this**, *then* run \`npm test\` and skip ~~that~~, see [the site](https://example.com/docs) and a note[^1].

{alt: "A map of the park", caption: "The map"}
![A map of the park](images/map.png)

{caption: "Opening hours"}
| Day | Hours |
| --- | --- |
| Monday | 9–5 |
| Sunday | closed |

{title: "app.js"}
\`\`\`js
console.log(1);
\`\`\`

A> **Info**
A>
A> A note here.

W> **Warning**
W>
W> A warning here.

T> **Success**
T>
T> A tip here.

E> **Danger**
E>
E> A error here.

I> **Info**
I>
I> A info here.

B> **Peace**
B>
B> A peace here.

> Leave no trace.
> — The rangers

1. Pack
   - Water
   - Map
2. Walk

* * *

[^1]: Seen at dawn.
`;

test('a doc writes the expected Markua: headings, marks, a captioned image and table, titled code, each callout tone, a quote, a list and a footnote', () => {
  assert.equal(toMarkua(DOC), EXPECTED);
});

test('doc text holding { } < > and other markup is escaped, so it stays text', () => {
  const out = toMarkua([p(t('{class: part} <b>x</b> {i: y} [z](w) *a* # A> W>')), { type: 'heading', level: 2, content: [t('{#id} <hr>')] }, { type: 'figure', caption: 'a "b" {c}', child: { type: 'image', src: 'a.png', alt: '<x>' } }]);
  assert.equal(out, [
    '\\{class: part\\} \\<b\\>x\\</b\\> \\{i: y\\} \\[z\\](w) \\*a\\* \\# A\\> W\\>',
    '## \\{\\#id\\} \\<hr\\>',
    '{alt: "\\<x\\>", caption: "a \\"b\\" \\{c\\}"}\n![\\<x\\>](a.png)',
  ].join('\n\n') + '\n');
  // A line of text that would open a list, a numbered item, a definition or a break stays text.
  assert.equal(toMarkua([p(t('- a\n2026. b\n: c\n---'))]), '\\- a\n2026\\. b\n\\: c\n\\---\n');
  // A link to an unsafe address is its words alone.
  assert.equal(toMarkua([p(t('go', { type: 'link', href: 'javascript:alert(1)' }))]), 'go\n');
});

test('a level 1 heading is a part in a book doc, whose title Leanpub holds', () => {
  const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
  assert.equal(toMarkua({ title: 'Trails', meta: { kind: 'book' }, blocks: [h(1, 'North'), h(2, 'Lakes')] }), '{class: part}\n# North\n\n## Lakes\n');
  assert.equal(toMarkua({ title: 'Trails', blocks: [h(1, 'Trails'), h(2, 'Lakes')] }), '# Trails\n\n## Lakes\n');
});

test('an empty doc writes nothing, and a doc writes the same text twice', () => {
  assert.equal(toMarkua([]), '');
  assert.equal(toMarkua([{ type: 'paragraph', content: [] }, { type: 'table', head: [], rows: [] }, { type: 'code', lang: '', value: '' }]), '');
  assert.equal(toMarkua(DOC), toMarkua(structuredClone(DOC)));
});

test('the writer file is render --format markua and the Markua registry writer, with its keeps', () => {
  assert.equal(writer.format.name, 'markua');
  assert.equal(writer.format.write(DOC), EXPECTED);
  assert.deepEqual(writer.registry.map((w) => [w.name, w.writes, w.write(DOC.blocks).output]), [['Markua', 'markua', toMarkua(DOC.blocks)]]);
  assert.deepEqual(Object.keys(keeps), ['Markua']);
});

test('an & that opens a character reference like &amp; is escaped, so the text reads back as written', () => {
  const words = 'Write &amp; or &copy; for & and ©, AT&T, &#43; and &CounterClockwiseContourIntegral; stay text';
  const out = toMarkua([p(t(words))]);
  assert.equal(out, 'Write \\&amp; or \\&copy; for & and ©, AT&T, &\\#43; and \\&CounterClockwiseContourIntegral; stay text\n');
  const back = fromMarkua(out);
  assert.deepEqual(back.doc.blocks, [p(t(words))]);
  // In a heading, a table cell, a callout and an attribute's "value" too.
  const doc = [
    { type: 'heading', level: 2, content: [t('Q&amp;A')] },
    { type: 'table', head: ['&lt;tag&gt;'], rows: [['a &nbsp; b']] },
    { type: 'figure', caption: 'x &amp; y', child: { type: 'image', src: 'resources/a.png', alt: '&quot;a&quot;' } },
  ];
  const read = fromMarkua(toMarkua(doc)).doc.blocks;
  assert.equal(read[0].content[0].value, 'Q&amp;A');
  assert.deepEqual([read[1].head[0][0].value, read[1].rows[0][0][0].value], ['&lt;tag&gt;', 'a &nbsp; b']);
  assert.deepEqual([read[2].caption, read[2].child.alt], ['x &amp; y', '&quot;a&quot;']);
});

test('a character reference split over two text runs is escaped too, so it reads back as written', () => {
  for (const [parts, written] of [
    [['&', 'amp;'], '\\&amp;'],
    [['a &', 'copy; b'], 'a \\&copy; b'],
    [['&am', 'p;', ' and ', '&lt;'], '\\&amp; and \\&lt;'],
  ]) {
    const out = toMarkua([p(...parts.map((v) => t(v)))]);
    assert.equal(out, `${written}\n`);
    assert.deepEqual(fromMarkua(out).doc.blocks, [p(t(parts.join('')))]);
  }
  // A mark between the & and its name keeps them apart: nothing to escape, and the words read back.
  const marked = toMarkua([p(t('&'), t('amp;', 'strong'))]);
  assert.equal(marked, '&**amp;**\n');
  assert.deepEqual(fromMarkua(marked).doc.blocks[0].content, [t('&'), { type: 'strong', children: [t('amp;')] }]);
});

test('a reference split by a mark that writes nothing, like underline, is escaped at the seam; AT&T stays bare', () => {
  for (const content of [
    [t('&'), t('amp;', 'underline')],
    [t('&'), { type: 'underline', children: [t('amp;')] }],
    [t('&'), t('a', 'underline'), t('mp;')],
    [t('&'), t('amp;', { type: 'link', href: 'javascript:alert(1)' })],
  ]) {
    const out = toMarkua([p(...content)]);
    assert.equal(out, '\\&amp;\n');
    assert.deepEqual(fromMarkua(out).doc.blocks, [p(t('&amp;'))]);
  }
  // A \ the text holds before the & is its own escape: the & still gets one.
  const slash = toMarkua([p(t('\\&'), t('amp;', 'underline'))]);
  assert.equal(slash, '\\\\\\&amp;\n');
  assert.deepEqual(fromMarkua(slash).doc.blocks, [p(t('\\&amp;'))]);
  // Nothing to escape where the name is not completed, or a code span sits between.
  assert.equal(toMarkua([p(t('AT&T'), t(' ok', 'underline'))]), 'AT&T ok\n');
  assert.equal(toMarkua([p(t('&'), t('amp;', 'code'))]), '&`amp;`\n');
});

test('many seams that each end in & read in linear time', () => {
  const content = Array.from({ length: 40_000 }, (_, i) => (i % 2 ? t('amp;', 'underline') : t('&')));
  const out = underBudget(1000, () => toMarkua([p(...content)]));
  assert.equal(out, `${'\\&amp;'.repeat(20_000)}\n`);
});

test('a seam after the longest name a reference may have (32 characters) is escaped as the joined text would be', () => {
  const name = 'a'.repeat(32);
  const split = toMarkua([p(t(`&${name}`), t(';', 'underline'))]);
  assert.equal(split, toMarkua([p(t(`&${name};`))]));
  assert.equal(split, `\\&${name};\n`);
  assert.deepEqual(fromMarkua(split).doc.blocks, [p(t(`&${name};`))]);
  // One letter past it is no reference: nothing to escape either way.
  assert.equal(toMarkua([p(t(`&a${name}`), t(';', 'underline'))]), `&a${name};\n`);
});

test('adjacent bold or italic spans are written as one span, so they read back as their words with no literal ** between', () => {
  const em = (...children) => ({ type: 'em', children });
  const strong = (...children) => ({ type: 'strong', children });
  assert.equal(toMarkua([p(em(t('a')), em(t('b')))]), '*ab*\n');
  assert.equal(toMarkua([p(strong(t('a')), { type: 'bold', children: [t('b')] })]), '**ab**\n');
  assert.equal(toMarkua([p(t('a', 'em'), t('b', { type: 'italic' }))]), '*ab*\n');
  assert.deepEqual(fromMarkua(toMarkua([p(t('see '), em(t('one')), em(t('two')), t(' and '), strong(t('three')), strong(t('four')))])).doc.blocks, [
    p(t('see '), em(t('onetwo')), t(' and '), strong(t('threefour'))),
  ]);
  assert.deepEqual(fromMarkua(toMarkua([p(em(strong(t('a'))), em(strong(t('b'))))])).doc.blocks, [p(em(strong(t('ab'))))]);
  // The joined words are escaped as one: an & ending one span and amp; opening the next is \&amp;.
  assert.equal(toMarkua([p(t('&', 'em'), t('amp;', 'em'))]), '*\\&amp;*\n');
  // Spans that differ stay apart: bold after italic, and a span with more on it than its words.
  // The italic is written _a_, so its * never pairs with the bold's beside it.
  assert.equal(toMarkua([p(em(t('a')), strong(t('b')))]), '_a_**b**\n');
  assert.deepEqual(fromMarkua(toMarkua([p(t('a', 'em'), t('b', 'strong'))])).doc.blocks, [p(em(t('a')), strong(t('b')))]);
});

test('many adjacent italic spans are written in linear time', () => {
  const content = Array.from({ length: 40_000 }, (_, i) => ({ type: 'em', children: [t(i % 2 ? 'b' : 'a')] }));
  const out = underBudget(1000, () => toMarkua([p(...content)]));
  assert.equal(out, `*${'ab'.repeat(20_000)}*\n`);
});

test('adjacent code, and italic spans of code, are written as one code span, so no literal `` reads back inside it', () => {
  const em = (...children) => ({ type: 'em', children });
  const code = (value) => ({ type: 'code', value });
  assert.equal(toMarkua([p(code('a'), code('b'))]), '`ab`\n');
  assert.deepEqual(fromMarkua(toMarkua([p(code('a'), code('b'))])).doc.blocks, [p(code('ab'))]);
  assert.deepEqual(fromMarkua(toMarkua([p(t('a', 'code'), t('b', 'code'))])).doc.blocks, [p(code('ab'))]);
  assert.equal(toMarkua([p(em(code('a')), em(code('b')))]), '*`ab`*\n');
  assert.deepEqual(fromMarkua(toMarkua([p(em(code('a')), em(code('b')))])).doc.blocks, [p(em(code('ab')))]);
  // Code of only spaces is a space between words, as before; it joins nothing.
  assert.equal(toMarkua([p(t('x'), code(' '), code('b'))]), 'x `b`\n');
});

test('what writes nothing between two bold or italic spans or code does not keep them apart', () => {
  const em = (...children) => ({ type: 'em', children });
  const code = (value) => ({ type: 'code', value });
  const input = p(em(t('a')), t(''), em(t('b')));
  assert.equal(toMarkua([input]), '*ab*\n');
  assert.deepEqual(fromMarkua(toMarkua([input])).doc.blocks, [p(em(t('ab')))]);
  assert.equal(toMarkua([p(em(t('a')), em(), '', t('', 'strong'), em(t('b')))]), '*ab*\n');
  assert.equal(toMarkua([p(code('a'), t(''), code(''), code('b'))]), '`ab`\n');
  // The input is left as it was.
  assert.deepEqual(input, p(em(t('a')), t(''), em(t('b'))));
});

test('many adjacent marked text runs and code spans are written in linear time', () => {
  const marked = Array.from({ length: 40_000 }, (_, i) => t(i % 2 ? 'b' : 'a', 'em'));
  assert.equal(
    underBudget(1000, () => toMarkua([p(...marked)])),
    `*${'ab'.repeat(20_000)}*\n`,
  );
  const code = Array.from({ length: 40_000 }, (_, i) => (i % 2 ? { type: 'code', value: 'b' } : t('', 'em')));
  assert.equal(
    underBudget(1000, () => toMarkua([p(...code)])),
    `\`${'b'.repeat(20_000)}\`\n`,
  );
});

test('a span that writes nothing at any depth does not keep two spans or code apart', () => {
  const em = (...children) => ({ type: 'em', children });
  const strong = (...children) => ({ type: 'strong', children });
  const code = (value) => ({ type: 'code', value });
  const input = p(em(t('a')), strong(em(t(''))), em(t('b')));
  assert.equal(toMarkua([input]), '*ab*\n');
  assert.deepEqual(fromMarkua(toMarkua([input])).doc.blocks, [p(em(t('ab')))]);
  assert.equal(toMarkua([p(code('a'), em(strong(t(''))), code('b'))]), '`ab`\n');
  assert.equal(toMarkua([p(code('a'), em(strong(em(t('', 'em')), t('', 'code'))), code('b'))]), '`ab`\n');
  // A span with words anywhere in it is written.
  assert.equal(toMarkua([p(code('a'), em(strong(t('')), t('x')), code('b'))]), '`a`*x*`b`\n');
});

test('empty text with a mark that writes words of its own, like a tag or link, is still written', () => {
  const em = (...children) => ({ type: 'em', children });
  assert.equal(toMarkua([p(t('', { type: 'tag', name: 'x' }))]), '\\#x\n');
  assert.equal(toMarkua([p(t('', { type: 'link', href: 'https://example.com/a' }))]), '[https://example.com/a](https://example.com/a)\n');
  // Between two italic spans it keeps them apart, as the words it writes stand between them.
  assert.equal(toMarkua([p(em(t('a')), t('', { type: 'tag', name: 'x' }), em(t('b')))]), '*a*\\#x*b*\n');
});

test('deeply nested empty spans are looked through in linear time', () => {
  let deep = { type: 'text', value: '' };
  for (let i = 0; i < 900; i++) deep = { type: i % 2 ? 'em' : 'strong', children: [deep] };
  const content = [];
  for (let i = 0; i < 2_000; i++) content.push({ type: 'em', children: [t('a')] }, deep);
  assert.equal(
    underBudget(1000, () => toMarkua([p(...content)])),
    `*${'a'.repeat(2_000)}*\n`,
  );
});

test('a mark whose words start or end in punctuation, with a word beside it, is written so it opens and ends there', () => {
  const em = (...children) => ({ type: 'em', children });
  const strong = (...children) => ({ type: 'strong', children });
  const strike = (...children) => ({ type: 'strikethrough', children });
  const code = (value) => ({ type: 'code', value });
  // Markua import reads a run of * or ~ as CommonMark does: before a word, a closer after punctuation
  // ends nothing, and after a word an opener before punctuation opens nothing. The word beside it is
  // then a character reference, which reads back as the same letter.
  const cases = [
    [[t('x'), strong(t('a.')), t('b')], 'x**a.**&#98;\n'],
    [[t('x'), strike(t('.a')), t('b')], '&#120;~~.a~~b\n'],
    [[t('x'), strike(strong(t('a'))), t('b')], '&#120;~~**a**~~&#98;\n'],
    [[t('x'), strong(strike(t('a'))), t('b')], '&#120;**~~a~~**&#98;\n'],
    [[t('x'), em(code('a')), t('b')], '&#120;*`a`*&#98;\n'],
    [[t('x'), strike(code('a')), t('b')], '&#120;~~`a`~~&#98;\n'],
    // A marked text run reads back as the spans its marks write.
    [[t('x'), t('a', 'strike', 'em'), t('b')], '&#120;~~*a*~~&#98;\n', [t('x'), strike(em(t('a'))), t('b')]],
    // A letter past the Basic Multilingual Plane is one reference, both halves of it.
    [[t('𝐱'), strong(t('.a')), t('𝐲')], '&#119857;**.a**𝐲\n'],
  ];
  for (const [content, written, back = content] of cases) {
    const out = toMarkua([p(...content)]);
    assert.equal(out, written);
    assert.deepEqual(fromMarkua(out).doc.blocks, [p(...back)], written);
  }
  // A word inside each edge, or space or punctuation outside one, needs nothing: it reads back as written.
  assert.equal(toMarkua([p(t('x'), strong(t('a')), t('b'))]), 'x**a**b\n');
  assert.equal(toMarkua([p(t('x '), strong(t('.a.')), t(' b'))]), 'x **.a.** b\n');
  assert.equal(toMarkua([p(t('('), strike(t('.a.')), t(')'))]), '(~~.a.~~)\n');
  assert.equal(toMarkua([p(t('😀'), strong(t('.a')), t('!'))]), '😀**.a**!\n');
  // An escaped * at a text's edge is no mark, and the mark beside it reads back whole.
  const starred = toMarkua([p(t('a*'), strong(t('b')))]);
  assert.equal(starred, 'a\\***b**\n');
  assert.deepEqual(fromMarkua(starred).doc.blocks, [p(t('a*'), strong(t('b')))]);
});

test('many marks with punctuation inside and words beside them are written in linear time', () => {
  const content = [];
  for (let i = 0; i < 20_000; i++) content.push(t('x'), { type: 'strikethrough', children: [{ type: 'strong', children: [t('a')] }] });
  content.push(t('x'));
  const out = underBudget(1000, () => toMarkua([p(...content)]));
  assert.equal(out, `${'&#120;~~**a**~~'.repeat(20_000)}&#120;\n`);
  const back = underBudget(2000, () => fromMarkua(out)).doc.blocks[0].content;
  assert.equal(back.filter((n) => n.type === 'strikethrough').length, 20_000);
});

test('a word beside a mark that no character reference reads back as is left as written, never turned to U+FFFD', () => {
  const strong = (...children) => ({ type: 'strong', children });
  // markdown-it reads &#133; (and any C0 or C1 control, surrogate or noncharacter) as U+FFFD.
  for (const c of ['\u0085', '\u0001', '\u007f', '﷐', '￿', '\u{1fffe}']) {
    const opens = toMarkua([p(t(`x${c}`), strong(t('.a')))]);
    assert.equal(opens, `x${c}**.a**\n`, JSON.stringify(c));
    assert.ok(!opens.includes('&#'), JSON.stringify(c));
    const ends = toMarkua([p(strong(t('a.')), t(`${c}x`))]);
    assert.equal(ends, `**a.**${c}x\n`, JSON.stringify(c));
    for (const out of [opens, ends]) assert.ok(!JSON.stringify(fromMarkua(out).doc).includes('�'), JSON.stringify(c));
  }
});

test('an escaped * or ~ ending a text is no closer, so the word after it stays a word', () => {
  const strong = (...children) => ({ type: 'strong', children });
  assert.equal(toMarkua([p(t('a*'), t('b', 'underline'))]), 'a\\*b\n');
  assert.equal(toMarkua([p(t('a~'), t('b', 'underline'))]), 'a\\~b\n');
  // A doc backslash before the * is an escaped backslash and an escaped *: three in all, still no closer.
  assert.equal(toMarkua([p(t('a\\*'), t('b', 'underline'))]), 'a\\\\\\*b\n');
  assert.deepEqual(fromMarkua(toMarkua([p(t('a\\*'), t('b', 'underline'))])).doc.blocks, [p(t('a\\*b'))]);
  // A closer after an escaped backslash, or after an escaped *, is one: the word after it is a reference.
  for (const words of ['a\\', 'a*']) {
    const out = toMarkua([p(strong(t(words)), t('b'))]);
    assert.ok(out.endsWith('**&#98;\n'), out);
    assert.deepEqual(fromMarkua(out).doc.blocks, [p(strong(t(words)), t('b'))], out);
  }
});

test('a long run of backslashes before a seam is read in linear time', () => {
  let run = t(`${'\\'.repeat(200_000)}*`);
  for (let i = 0; i < 8; i++) run = { type: 'underline', children: [run] };
  const out = underBudget(1000, () => toMarkua([p(run, t('b', 'underline'))]));
  assert.equal(out, `${'\\'.repeat(400_000)}\\*b\n`);
});
