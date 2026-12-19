// toDita writes a doc's first words as a <shortdesc> ahead of its <body>, the summary a DITA map shows
// under a link. fromDita reads a plain <shortdesc> holding just those words of the blocks after it as that
// summary, not as a paragraph of its own, so a doc reads back with its first paragraph once. A shortdesc
// written by hand with other words, or with markup, still reads as a paragraph.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { firstWords } from './dita.js';
import { fromDita, toDita } from './index.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
// What fromDita reads of a topic, and of the same topic with its <shortdesc> line taken out.
const read = (xml) => fromDita(xml);
const withoutShort = (xml) => xml.replace(/^<shortdesc>.*<\/shortdesc>\n/m, '');
const topic = (inner) => `<?xml version="1.0" encoding="UTF-8"?>\n<topic id="t">\n<title>T</title>\n${inner}\n</topic>\n`;

test('a doc toDita writes reads back with its first paragraph once, not twice', () => {
  for (const doc of [
    { blocks: [p(t('Hello world'))] },
    { title: 'Guide', blocks: [p(t('Hello world'))] },
    { title: 'Guide', blocks: [p(t('One.')), p(t('Two.'))] },
    { title: 'Marks', blocks: [p(t('Say '), t('hello', ['bold']), t(' to '), t('the guide', [{ type: 'link', attrs: { href: 'https://example.com/g' } }]), t(' & <go> "now".'))] },
  ]) {
    const xml = toDita(doc);
    assert.match(xml, /<shortdesc>/, JSON.stringify(doc));
    const { doc: back, notices } = read(xml);
    assert.equal(validate(back).ok, true);
    assert.deepEqual(notices, []);
    assert.equal(back.blocks.length, doc.blocks.length, JSON.stringify(back.blocks));
    // The same blocks as the topic with no shortdesc at all.
    assert.deepEqual(back, read(withoutShort(xml)).doc, JSON.stringify(doc));
  }
});

test('a longer doc: headings, lists, a quote and footnotes left out of the shortdesc, its excerpt cut at 250 characters', () => {
  const long = 'Beans grow fast in warm soil and want water every morning. '.repeat(8);
  const doc = {
    title: 'Beans',
    blocks: [
      h(2, 'Planting'),
      p(t(long), t('Since 1999[1].')),
      { type: 'list', items: [[t('Seeds')], [t('Water')]] },
      h(3, 'Care'),
      { type: 'blockquote', content: [t('Patience.')], cite: 'A gardener' },
      p(t('Pick in summer.')),
      { type: 'footnote', notes: [{ text: 'In the old garden.' }] },
    ],
  };
  const xml = toDita(doc);
  const short = /<shortdesc>(.*)<\/shortdesc>/.exec(xml)?.[1] ?? '';
  // The summary is cut: what it holds is only the start of the first paragraph.
  assert.ok(short.length > 200 && short.length < 300, short);
  const { doc: back, notices } = read(xml);
  assert.deepEqual(notices, []);
  assert.deepEqual(back, read(withoutShort(xml)).doc);
  assert.deepEqual(back.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'heading', 'blockquote', 'paragraph', 'footnote']);
  // And the summary is what firstWords gives for the blocks read back, which is how import knows it.
  assert.equal(firstWords(back.blocks), short.replaceAll('&amp;', '&'));
});

test('a shortdesc written by hand with its own words, with markup, alone, or after the body is a paragraph', () => {
  // Its own words: a summary that is not the body's first words is kept ahead of them.
  assert.deepEqual(read(topic('<shortdesc>How to plant beans.</shortdesc>\n<body><p>Dig a hole.</p></body>')).doc.blocks, [p(t('How to plant beans.')), p(t('Dig a hole.'))]);
  // The body's first words, but in bold: toDita never writes markup in a shortdesc, so this one is the author's.
  assert.deepEqual(read(topic('<shortdesc><b>Dig</b> a hole.</shortdesc>\n<body><p>Dig a hole.</p></body>')).doc.blocks, [
    { type: 'paragraph', content: [{ type: 'strong', children: [t('Dig')] }, t(' a hole.')] },
    p(t('Dig a hole.')),
  ]);
  // Only a shortdesc, no body: its words are the doc's only words.
  assert.deepEqual(read(topic('<shortdesc>Dig a hole.</shortdesc>\n<body/>')).doc.blocks, [p(t('Dig a hole.'))]);
  // The first words of the body ahead of other words: the summary is not the excerpt, so it stays.
  assert.deepEqual(read(topic('<shortdesc>Dig</shortdesc>\n<body><p>Dig a hole.</p></body>')).doc.blocks, [p(t('Dig')), p(t('Dig a hole.'))]);
  // Words in the topic ahead of the shortdesc: it is not the first block, so it reads as a paragraph.
  assert.deepEqual(read(topic('Before\n<shortdesc>Dig a hole.</shortdesc>\n<body><p>Dig a hole.</p></body>')).doc.blocks.length, 3);
  // A title and a prolog ahead of it are read elsewhere: the shortdesc is still first, and still a summary.
  assert.deepEqual(read(topic('<prolog><author>Ada</author></prolog>\n<shortdesc>Dig a hole.</shortdesc>\n<body><p>Dig a hole.</p></body>')).doc.blocks, [p(t('Dig a hole.'))]);
});

test('a shortdesc with an attribute is the author\'s: an outputclass hN heading keeps its id, so a link to it still lands', () => {
  // toDita never writes an attribute on <shortdesc>: one with an id or an outputclass names its own block.
  const xml = topic('<shortdesc outputclass="h2" id="intro">Hello</shortdesc>\n<body><p><xref href="#t/intro">Hello</xref></p></body>');
  const { doc, notices } = read(xml);
  assert.deepEqual(notices, []);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph']);
  assert.equal(doc.blocks[0].id, 'intro');
  assert.equal(doc.blocks[0].level, 2);
  assert.deepEqual(doc.blocks[1].content, [{ type: 'link', href: '#intro', children: [t('Hello')] }]);
  // A plain-looking one with only an id, or only an outputclass, is kept too: its words are a paragraph.
  for (const attrs of [' id="intro"', ' outputclass="lead"']) {
    const back = read(topic(`<shortdesc${attrs}>Dig a hole.</shortdesc>\n<body><p>Dig a hole.</p></body>`)).doc.blocks;
    assert.deepEqual(back, [p(t('Dig a hole.')), p(t('Dig a hole.'))], attrs);
  }
});

test('notices of the blocks after a dropped shortdesc point at those blocks, one place up', () => {
  // A first paragraph past 250 characters, so the summary is its start alone, then a portabledoc fence that
  // is not JSON: readMarkdown keeps it as code, with a notice at its block's path.
  const long = 'Beans grow fast in warm soil and want water every morning. '.repeat(6);
  const body = `<body><p>${long}</p><codeblock outputclass="language-portabledoc">nope</codeblock></body>`;
  const short = firstWords(read(topic(body)).doc.blocks);
  assert.ok(short.length < long.length, short);
  const { doc, notices } = read(topic(`<shortdesc>${short}</shortdesc>\n${body}`));
  const kept = read(topic(body));
  assert.deepEqual(doc, kept.doc);
  assert.deepEqual(notices.map((n) => [n.code, n.path]), [['fence_not_json', '/blocks/1']]);
  assert.deepEqual(notices, kept.notices.map((n) => ({ ...n, line: n.line + 1 })));
});

test('a doc of 20,000 paragraphs reads back with its first paragraph once, in linear time', () => {
  const doc = { title: 'Many', blocks: Array.from({ length: 20000 }, (_, i) => p(t(`Paragraph ${i} of words.`))) };
  const xml = toDita(doc);
  const { doc: back } = underBudget(1500, () => read(xml));
  assert.equal(back.blocks.length, 20000);
  assert.deepEqual(back.blocks[0], p(t('Paragraph 0 of words.')));
});
