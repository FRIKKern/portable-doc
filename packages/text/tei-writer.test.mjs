// SPDX-License-Identifier: Apache-2.0
// toTei writes a doc as TEI P5 XML: a <teiHeader> of the title, authors, date, language and tags, then a
// <body> where each heading opens a <div> with its anchor as xml:id and a <head>, marks as <hi rend>
// and <code>, links as <ref target>, a captioned image as a <figure>, a <table> with a label row,
// bulleted, numbered and gloss <list>s, <quote>, <ab type="code">, <formula notation="TeX">, a callout
// as <note type>, footnotes as <note place="foot"> and the references as a <listBibl>. Doc text goes
// through one escape, so { } < > & in it stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { elements, localName, parseXml } from '../cli/xml-read.js';
import { toTei, writer } from './writers/tei.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field notes',
  meta: { author: ['Ada Byron', { name: 'Mary Somerville' }], date: '1843-07-01', lang: 'en', tags: ['letters', 'engines'] },
  blocks: [
    p(t('Before any heading.')),
    { type: 'heading', level: 1, content: [t('The engine')] },
    p(t('Some '), t('bold', ['bold']), t(', '), t('italic', ['italic']), t(', '), t('under', ['underline']), t(', '), t('gone', ['strike']), t(', x'), t('2', ['sup']), t(', H'), t('2', ['sub']), t('O and '), t('run()', ['code']), t('; see '), t('the cards', link('#cards')), t(' and '), t('the archive', link('https://example.org/archive')), t('.[1]')),
    { type: 'heading', level: 2, id: 'cards', content: [t('Punched cards')] },
    { type: 'figure', caption: 'The loom', child: { type: 'image', src: 'https://example.org/loom.png', alt: 'A Jacquard loom', width: 640 } },
    { type: 'heading', level: 3, content: [t('Operations')] },
    { type: 'table', head: [[t('Card')], [t('Use')]], rows: [[[t('Number')], [t('Holds a value')]], [[t('Operation')], [t('Says what to do')]]] },
    { type: 'list', items: [[t('Mill')], { content: [t('Store')], children: [{ type: 'list', ordered: true, items: [[t('first')], [t('second')]] }] }] },
    { type: 'list', items: [{ content: [t('Mill', ['bold'])], children: [p(t('Where sums are done'))] }, { content: [t('Store', ['bold'])], children: [p(t('Where numbers wait'))] }] },
    { type: 'heading', level: 2, content: [t('Notes')] },
    { type: 'blockquote', content: [t('It weaves algebraic patterns.')], cite: 'Note A' },
    { type: 'code', lang: 'js', value: 'const n = 1;\nn + 1;\n' },
    { type: 'equation', tex: 'B_1 = -\\frac{1}{2}', display: true },
    { type: 'callout', tone: 'warn', title: 'Mind the cards', content: [t('Order matters')], slots: { body: [p(t('Check twice'))] } },
    { type: 'footnote', notes: [{ text: 'Menabrea, 1842.' }] },
    { type: 'heading', level: 2, content: [t('References')] },
    { type: 'paragraph', id: 'ref-menabrea', content: [t('[1] Menabrea (1842). Sketch of the Analytical Engine.')] },
  ],
};

test('a doc with meta, three heading levels, every mark, links, a captioned image, a table, three kinds of list, a quote, code, math, a callout, a footnote and references writes the expected TEI', () => {
  assert.equal(
    toTei(GUIDE),
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<TEI xmlns="http://www.tei-c.org/ns/1.0" xml:lang="en">',
      '<teiHeader>',
      '<fileDesc>',
      '<titleStmt><title>Field notes</title><author>Ada Byron</author><author>Mary Somerville</author></titleStmt>',
      '<publicationStmt><p><date>1843-07-01</date></p></publicationStmt>',
      '<sourceDesc><p>Born digital</p></sourceDesc>',
      '</fileDesc>',
      '<profileDesc><langUsage><language ident="en"/></langUsage><textClass><keywords><term>letters</term><term>engines</term></keywords></textClass></profileDesc>',
      '</teiHeader>',
      '<text>',
      '<body>',
      '<p>Before any heading.</p>',
      '<div xml:id="the-engine"><head>The engine</head>',
      '<p>Some <hi rend="bold">bold</hi>, <hi rend="italic">italic</hi>, <hi rend="underline">under</hi>, <hi rend="strikethrough">gone</hi>, x<hi rend="sup">2</hi>, H<hi rend="sub">2</hi>O and <code>run()</code>; see <ref target="#cards">the cards</ref> and <ref target="https://example.org/archive">the archive</ref>.<note place="foot" xml:id="fn-1" n="1">Menabrea, 1842.</note></p>',
      '<div xml:id="cards"><head>Punched cards</head>',
      '<figure><head>The loom</head><graphic url="https://example.org/loom.png" width="640px"/><figDesc>A Jacquard loom</figDesc></figure>',
      '<div xml:id="operations"><head>Operations</head>',
      '<table rows="3" cols="2"><row role="label"><cell>Card</cell><cell>Use</cell></row><row><cell>Number</cell><cell>Holds a value</cell></row><row><cell>Operation</cell><cell>Says what to do</cell></row></table>',
      '<list rend="bulleted"><item>Mill</item><item>Store<list rend="numbered"><item n="1">first</item><item n="2">second</item></list></item></list>',
      '<list type="gloss"><label>Mill</label><item><p>Where sums are done</p></item><label>Store</label><item><p>Where numbers wait</p></item></list>',
      '</div>',
      '</div>',
      '<div xml:id="notes"><head>Notes</head>',
      '<cit><quote>It weaves algebraic patterns.</quote><bibl>Note A</bibl></cit>',
      '<ab type="code" subtype="js">const n = 1;',
      'n + 1;</ab>',
      '<p><formula notation="TeX" rend="display">B_1 = -\\frac{1}{2}</formula></p>',
      '<note type="warning"><label>Mind the cards</label><p>Order matters</p><p>Check twice</p></note>',
      '</div>',
      '<div xml:id="references"><head>References</head>',
      '<listBibl><bibl xml:id="ref-menabrea">[1] Menabrea (1842). Sketch of the Analytical Engine.</bibl></listBibl>',
      '</div>',
      '</div>',
      '</body>',
      '</text>',
      '</TEI>',
    ].join('\n') + '\n',
  );
});

test('the output is well-formed XML, and the same twice', () => {
  const out = toTei(GUIDE);
  const root = parseXml(out);
  assert.equal(localName(root.name), 'TEI');
  assert.deepEqual([...elements(root)].filter((e) => localName(e.name) === 'div').map((e) => e.attrs['xml:id']), ['the-engine', 'cards', 'operations', 'notes', 'references']);
  assert.equal(toTei(structuredClone(GUIDE)), out);
  for (const doc of [{ blocks: [] }, [], { blocks: [{ type: 'heading', level: 2, content: [] }, p()] }]) {
    assert.ok(toTei(doc).includes('<body>\n<p/>\n</body>'), 'a body with nothing to say holds one empty <p/>');
    parseXml(toTei(doc));
  }
});

test('text holding { } < > & and quotes is escaped everywhere, so it stays text', () => {
  const nasty = '{x} <b>a</b> & "q" </body>';
  const doc = {
    title: nasty,
    meta: { author: nasty, date: nasty, tags: [nasty], lang: 'en" onload="x' },
    blocks: [
      { type: 'heading', level: 2, content: [t(nasty)] },
      p(t(nasty), t(nasty, ['bold']), t(nasty, ['code']), t(nasty, link('https://example.org/?a=1&b="2"'))),
      { type: 'image', src: 'https://example.org/i.png?a=1&b=2', alt: nasty },
      { type: 'code', lang: '"><x', value: `<script>${nasty}</script>` },
      { type: 'callout', tone: '"><x', title: nasty, content: [t(nasty)] },
      { type: 'table', head: [[t(nasty)]], rows: [[[t(nasty)]]] },
      { type: 'equation', tex: 'a < b & {c}', display: true },
      { type: 'stat-grid', title: nasty },
    ],
  };
  const out = toTei(doc);
  const root = parseXml(out);
  assert.doesNotMatch(out, /<b>|<\/b>|<script|<x\b|onload/);
  assert.ok(out.includes('{x} &lt;b&gt;a&lt;/b&gt; &amp; &quot;q&quot; &lt;/body&gt;'), out);
  assert.ok(out.includes('<ref target="https://example.org/?a=1&amp;b=%222%22">') || out.includes('<ref target="https://example.org/?a=1&amp;b=&quot;2&quot;">'), out);
  assert.ok(out.includes('<formula notation="TeX" rend="display">a &lt; b &amp; {c}</formula>'), out);
  // Read back, the words are the doc's own: each element's text, its references read, holds them as written.
  const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"' };
  const read = (s) => s.replace(/&(amp|lt|gt|quot);/g, (_, e) => ENTITY[e]);
  const texts = [...elements(root)].map((e) => read(e.text));
  for (const name of ['title', 'author', 'term', 'head', 'figDesc', 'label', 'cell']) assert.ok([...elements(root)].some((e) => localName(e.name) === name && read(e.text) === nasty), name);
  assert.ok(texts.some((s) => s === `<script>${nasty}</script>`), 'code keeps its source');
  // A control character and a lone surrogate, which XML cannot hold, are the replacement character.
  const odd = toTei({ blocks: [p(t('a\u0001b\ud800c'))] });
  assert.ok(odd.includes('<p>a\ufffdb\ufffdc</p>'), odd);
  parseXml(odd);
});

test('render --format tei runs toTei; the registry writes the body blocks alone, with only the ids the doc gives', () => {
  assert.equal(writer.format.name, 'tei');
  assert.equal(writer.format.ending, 'xml');
  assert.equal(writer.format.write(GUIDE), toTei(GUIDE));
  const [row] = writer.registry;
  assert.equal(row.name, 'TEI');
  const body = row.write(GUIDE.blocks).output;
  assert.ok(body.startsWith('<p>Before any heading.</p>\n<div><head>The engine</head>\n') && body.endsWith('</div>\n</div>\n'), body);
  assert.ok(body.includes('<div xml:id="cards"><head>Punched cards</head>') && body.includes('<ref target="#cards">'), body);
  assert.doesNotMatch(body, /<\/?body>|teiHeader|xml:id="the-engine"/);
  parseXml(`<body>${body}</body>`);
  assert.equal(row.write([]).output, '');
});

test('a title or alt holding a long run of spaces, and code holding a long run of line ends, are written in linear time', () => {
  // /\s*\n\s*/ tried again from every space of a run with no line end, and /\n+$/ from every line end of a run
  // something follows: 50,000 of each took seconds. Each run is now read once, and the output is the same.
  const gap = ' '.repeat(50_000);
  const ends = '\n'.repeat(50_000);
  const doc = {
    title: `Long${gap}title`,
    blocks: [
      { type: 'image', src: 'https://example.org/a.png', alt: `wide${gap}alt` },
      { type: 'code', value: `a${ends}b\n\n` },
    ],
  };
  assert.equal(
    underBudget(250, () => toTei(doc)),
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<TEI xmlns="http://www.tei-c.org/ns/1.0">',
      '<teiHeader>',
      '<fileDesc>',
      `<titleStmt><title>Long${gap}title</title></titleStmt>`,
      '<publicationStmt><p>Unpublished</p></publicationStmt>',
      '<sourceDesc><p>Born digital</p></sourceDesc>',
      '</fileDesc>',
      '</teiHeader>',
      '<text>',
      '<body>',
      `<figure><graphic url="https://example.org/a.png"/><figDesc>wide${gap}alt</figDesc></figure>`,
      `<ab type="code">a${ends}b</ab>`,
      '</body>',
      '</text>',
      '</TEI>',
      '',
    ].join('\n'),
  );
  // A run holding a line end is still one space, and only the line ends at the close of code go.
  assert.ok(toTei({ title: ' a \t\n \r\n b ', blocks: [{ type: 'code', value: '\n x \n\n' }] }).includes('<title>a b</title>'));
  assert.ok(toTei({ blocks: [{ type: 'code', value: '\n x \n\n' }] }).includes('<ab type="code">\n x </ab>'));
});
