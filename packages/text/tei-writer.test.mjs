// toTei writes a doc as TEI P5: a teiHeader of title, authors, date, Born digital, langUsage and keywords,
// then a body where each heading opens a <div> nested by level, <hi rend> and <code> marks, <ref target>
// links, a <figure> with <graphic> and <figDesc>, a <table> with a label row, bulleted, numbered and gloss
// lists, <quote>, <ab type="code">, <formula notation="TeX">, a callout's <note type>, a footnote's
// <note place="foot"> and a <listBibl> of the ref- paragraphs. Doc text goes through one escape.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseXml } from '../cli/xml-read.js';
import { toTei } from './tei.js';
import { writer } from './writers/tei.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];
const EDITION = {
  title: 'Field letters',
  meta: { author: ['Ada Lind', { name: 'Bo Ek' }], date: '2026-12-01', lang: 'nb', tags: ['letters', 'archive'] },
  blocks: [
    { type: 'heading', level: 1, id: 'intro', content: [t('Introduction')] },
    p(t('Ink '), t('bold', ['bold']), t(' '), t('slant', ['italic']), t(' '), t('under', ['underline']), t(' '), t('gone', ['strike']), t(' x'), t('2', ['sup']), t(' H'), t('2', ['sub']), t('O '), t('pd', ['code']), t('; see '), t('the archive', link('https://example.com/a')), t(', '), t('the sources', link('#sources')), t(' and '), t('bad', link('javascript:alert(1)')), t(' [1].')),
    { type: 'heading', level: 2, id: 'sources', content: [t('Sources')] },
    { type: 'figure', caption: 'The first letter', child: { type: 'image', src: 'https://example.com/letter.png', alt: 'A folded letter', width: 640 } },
    { type: 'table', head: [[t('Year')], [t('Place')]], rows: [[[t('1851')], [t('Bergen')]]] },
    { type: 'heading', level: 3, content: [t('Lists')] },
    { type: 'list', items: [[t('ink')], { content: [t('paper')], children: [{ type: 'list', ordered: true, items: [[t('rag')], [t('wood')]] }] }] },
    { type: 'list', ordered: true, start: 3, items: [[t('third')]] },
    { type: 'list', items: [{ content: [t('Recto', ['bold'])], children: [p(t('The front'))] }] },
    { type: 'heading', level: 2, content: [t('Readings')] },
    { type: 'blockquote', content: [t('Write soon.')], cite: 'A letter' },
    { type: 'code', lang: 'xml', value: '<hi rend="x"/>' },
    { type: 'equation', tex: 'a < b', display: true },
    { type: 'callout', tone: 'warn', title: 'Fragile', content: [t('Handle with gloves')] },
    { type: 'footnote', notes: [{ text: 'Dated by the postmark.' }] },
    { type: 'heading', level: 1, content: [t('References')] },
    { type: 'paragraph', id: 'ref-knuth', content: [t('Knuth, The TeXbook.')] },
  ],
};

const HEADER = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<TEI xmlns="http://www.tei-c.org/ns/1.0" xml:lang="nb">',
  '<teiHeader>',
  '<fileDesc><titleStmt><title>Field letters</title><author>Ada Lind</author><author>Bo Ek</author></titleStmt>',
  '<publicationStmt><p><date when="2026-12-01">2026-12-01</date></p></publicationStmt>',
  '<sourceDesc><p>Born digital</p></sourceDesc></fileDesc>',
  '<profileDesc><langUsage><language ident="nb"/></langUsage><textClass><keywords><term>letters</term><term>archive</term></keywords></textClass></profileDesc>',
  '</teiHeader>',
];
const BODY = [
  '<div xml:id="intro"><head>Introduction</head>',
  '<p>Ink <hi rend="bold">bold</hi> <hi rend="italic">slant</hi> <hi rend="underline">under</hi> <hi rend="strikethrough">gone</hi> x<hi rend="sup">2</hi> H<hi rend="sub">2</hi>O <code>pd</code>; see <ref target="https://example.com/a">the archive</ref>, <ref target="#sources">the sources</ref> and bad <note place="foot" n="1" xml:id="fn-1">Dated by the postmark.</note>.</p>',
  '<div xml:id="sources"><head>Sources</head>',
  '<figure><head>The first letter</head><graphic url="https://example.com/letter.png" width="640px"/><figDesc>A folded letter</figDesc></figure>',
  '<table cols="2"><row role="label"><cell>Year</cell><cell>Place</cell></row><row><cell>1851</cell><cell>Bergen</cell></row></table>',
  '<div><head>Lists</head>',
  '<list rend="bulleted"><item>ink</item><item>paper<list rend="numbered"><item>rag</item><item>wood</item></list></item></list>',
  '<list rend="numbered" n="3"><item>third</item></list>',
  '<list type="gloss"><label>Recto</label><item><p>The front</p></item></list>',
  '</div>',
  '</div>',
  '<div><head>Readings</head>',
  '<cit><quote><p>Write soon.</p></quote><bibl>A letter</bibl></cit>',
  '<ab type="code" subtype="xml">&lt;hi rend=&quot;x&quot;/&gt;</ab>',
  '<p><formula notation="TeX" rend="display">a &lt; b</formula></p>',
  '<note type="warning"><label>Fragile</label><p>Handle with gloves</p></note>',
  '</div>',
  '</div>',
  '<div><head>References</head>',
  '<listBibl><bibl xml:id="ref-knuth">Knuth, The TeXbook.</bibl></listBibl>',
  '</div>',
];

test('a doc with meta, three heading levels, every mark, links, a captioned image, a table, three kinds of list, a quote, code, math, a warning callout, a footnote and references writes the expected TEI', () => {
  assert.equal(toTei(EDITION), `${[...HEADER, '<text><body>', ...BODY, '</body></text>', '</TEI>'].join('\n')}\n`);
});

test('the output is well-formed XML, the same twice, and the registry writes the body alone', () => {
  const out = toTei(EDITION);
  assert.doesNotThrow(() => parseXml(out));
  assert.equal(toTei(structuredClone(EDITION)), out);
  assert.equal(writer.registry[0].write(EDITION.blocks).output, `${BODY.join('\n')}\n`);
  assert.equal(writer.format.write(EDITION), out);
  assert.match(toTei({ blocks: [] }), /<title\/>[\s\S]*<publicationStmt><p\/><\/publicationStmt>[\s\S]*<body>\n<p\/>\n<\/body>/);
});

test('{ } < > & and quotes in doc text, meta and attributes stay text', () => {
  const odd = '{{x}} <b>&amp; "q"</b>';
  const out = toTei({
    title: odd,
    meta: { author: odd, tags: [odd], date: odd },
    blocks: [
      { type: 'heading', level: 2, id: 'a"b', content: [t(odd)] },
      p(t(odd, ['bold']), t(odd, link('https://example.com/?a=1&b="2"'))),
      { type: 'image', src: 'https://example.com/i.png?a=<1>&b', alt: odd },
      { type: 'code', lang: 'x"><y', value: odd },
      { type: 'callout', tone: '"><x', title: odd, content: [t(odd)] },
    ],
  });
  assert.doesNotThrow(() => parseXml(out));
  assert.doesNotMatch(out, /<b>|<\/b>|<y|<x|\sid="a/);
  const escaped = '{{x}} &lt;b&gt;&amp;amp; &quot;q&quot;&lt;/b&gt;';
  for (const where of [`<title>${escaped}</title>`, `<author>${escaped}</author>`, `<term>${escaped}</term>`, `<date>${escaped}</date>`, `<head>${escaped}</head>`, `<figDesc>${escaped}</figDesc>`, `<label>${escaped}</label>`, `<hi rend="bold">${escaped}</hi>`]) assert.ok(out.includes(where), where);
  assert.ok(out.includes('<ref target="https://example.com/?a=1&amp;b=&quot;2&quot;">'));
  assert.ok(out.includes('<graphic url="https://example.com/i.png?a=&lt;1&gt;&amp;b"/>'));
  assert.ok(out.includes('<note type="info">') && out.includes('<ab type="code" subtype="xy">') && out.includes('<div><head>'));
});
