// SPDX-License-Identifier: Apache-2.0
// fromTei: a TEI P5 file reads as a doc with its header as meta, its addresses pass safeUrl and
// safeImageUrl, a DOCTYPE's entities are never expanded, the words stay words, and hostile inputs end on the
// work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/tei.js';
import { fromTei } from './tei-import.js';
import { toTei } from './writers/tei.js';

const t = (value) => ({ type: 'text', value });
const strong = (...children) => ({ type: 'strong', children });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);
const tei = (body) => `<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><fileDesc><titleStmt><title>T</title></titleStmt></fileDesc></teiHeader><text><body>${body}</body></text></TEI>`;

const TEI = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE TEI SYSTEM "tei_all.dtd">
<TEI xmlns="http://www.tei-c.org/ns/1.0" xml:lang="en">
<teiHeader><fileDesc>
  <titleStmt><title type="main">Tents in the rain</title><title type="sub">Notes</title>
    <author><persName><forename>Ada</forename> <surname>Example</surname></persName></author><author>Bo Sample</author></titleStmt>
  <publicationStmt><publisher>Field Press</publisher><date when="2026-12-05">5 December 2026</date></publicationStmt>
  <sourceDesc><p>Born digital.</p></sourceDesc></fileDesc>
  <profileDesc><textClass><keywords><term>tents</term><term>rain</term></keywords></textClass></profileDesc>
</teiHeader>
<text><body>
<div xml:id="s1"><head>Set up</head>
  <p>Read <hi rend="bold">this</hi>, <hi rend="italic">that</hi>, <hi rend="underline">u</hi>, <hi rend="strikethrough">s</hi>, <hi rend="bold italic">both</hi>, <hi rend="code">pegs()</hi>, <code>x()</code>, <emph>e</emph>, H<hi rend="sub">2</hi>O and x<hi rend="sup">2</hi>; see <ref target="https://example.com/tents">the site</ref> and <ref target="#f1">Figure 1</ref>.<note place="foot">The <hi rend="italic">first</hi> note.</note></p>
  <p>Line one<lb/>line two</p>
  <div xml:id="s1a"><head>Pegs</head>
    <list type="ordered"><item>one</item><item>two<list><item>inner</item></list></item></list>
    <list type="gloss"><label>peg</label><item>a stake</item><label>fly</label><item>a sheet</item></list>
    <cit><quote>Pitch it high.</quote><bibl>A guide</bibl></cit>
    <quote>Stay dry.</quote>
    <note>Check the forecast.</note>
    <p><formula notation="TeX">E = mc^2</formula></p>
    <p>Inline <formula notation="TeX">a+b</formula> math.</p>
  </div>
</div>
<figure xml:id="f1"><graphic url="tent.png"/><head>A tent.</head><figDesc>A tent</figDesc></figure>
<table xml:id="t1"><head>Gear.</head><row role="label"><cell>Item</cell><cell>Count</cell></row><row><cell>Peg</cell><cell><hi rend="bold">8</hi></cell></row></table>
</body>
<back><listBibl><head>Works cited</head><bibl>Example A. <title>Tents</title>. 2026.</bibl><biblStruct><monogr><author>Sample</author><title>Rain</title><imprint><date>2025</date></imprint></monogr></biblStruct></listBibl></back>
</text></TEI>
`;

test('a TEI file reads to its meta, sections, marks, links, breaks, lists, quotes, notes, math, figure, table and references', () => {
  const { doc, notices } = fromTei(TEI);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Tents in the rain');
  assert.deepEqual(doc.meta, { lang: 'en', author: ['Ada Example', 'Bo Sample'], date: '2026-12-05', tags: ['tents', 'rain'] });
  const [h1, p, lines, h2, list, gloss, cit, quote, callout, eq, inline, fig, table, refsHead, refs, notes] = doc.blocks;
  assert.deepEqual(h1, { type: 'heading', level: 2, content: [t('Set up')], id: 's1' });
  assert.deepEqual(p.content, [
    t('Read '), strong(t('this')), t(', '), { type: 'em', children: [t('that')] }, t(', '), { type: 'underline', children: [t('u')] }, t(', '),
    { type: 'strikethrough', children: [t('s')] }, t(', '), strong({ type: 'em', children: [t('both')] }), t(', '), { type: 'code', value: 'pegs()' }, t(', '),
    { type: 'code', value: 'x()' }, t(', '), { type: 'em', children: [t('e')] }, t(', H'), { type: 'text', value: '2', marks: ['sub'] }, t('O and x'),
    { type: 'text', value: '2', marks: ['sup'] }, t('; see '), { type: 'link', href: 'https://example.com/tents', children: [t('the site')] }, t(' and '),
    { type: 'link', href: '#f1', children: [t('Figure 1')] }, t('.[1]'),
  ]);
  assert.deepEqual(lines.content, [t('Line one\nline two')]);
  assert.deepEqual(h2, { type: 'heading', level: 3, content: [t('Pegs')], id: 's1a' });
  assert.deepEqual(list, { type: 'list', ordered: true, items: [[t('one')], { content: [t('two')], children: [{ type: 'list', items: [[t('inner')]] }] }] });
  assert.deepEqual(gloss, { type: 'list', items: [[strong(t('peg')), t(': a stake')], [strong(t('fly')), t(': a sheet')]] });
  assert.deepEqual(cit, { type: 'blockquote', content: [t('Pitch it high.')], attribution: 'A guide' });
  assert.deepEqual(quote, { type: 'blockquote', content: [t('Stay dry.')] });
  assert.deepEqual(callout, { type: 'callout', tone: 'info', content: [t('Check the forecast.')] });
  assert.deepEqual(eq, { type: 'equation', tex: 'E = mc^2', display: true });
  assert.deepEqual(inline.content, [t('Inline '), { type: 'code', value: 'a+b' }, t(' math.')]);
  assert.deepEqual(fig, { type: 'figure', caption: 'A tent.', child: { type: 'image', src: './tent.png', alt: 'A tent' }, id: 'f1' });
  assert.deepEqual(table, { type: 'figure', caption: 'Gear.', id: 't1', child: { type: 'table', head: [[t('Item')], [t('Count')]], rows: [[[t('Peg')], [strong(t('8'))]]] } });
  assert.deepEqual(refsHead, { type: 'heading', level: 2, content: [t('Works cited')] });
  assert.deepEqual(refs, { type: 'list', items: [[t('Example A. Tents. 2026.')], [t('Sample Rain 2025')]] });
  assert.deepEqual(notes, { type: 'footnote', notes: [{ text: 'The first note.' }] });
  assert.equal(doc.blocks.length, 16);
});

test('a code block toTei writes reads back as code: its lines, indent, < & and language kept', () => {
  const value = 'if (a < b && c) {\n  run("x");\n}';
  const { doc, notices } = fromTei(toTei({ title: 'T', blocks: [{ type: 'code', lang: 'js', value: `${value}\n` }, { type: 'list', items: [{ content: [t('step')], children: [{ type: 'code', value: 'ls -l\ncd ..' }] }] }] }));
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks, [
    { type: 'code', value, lang: 'js' },
    { type: 'list', items: [{ content: [t('step')], children: [{ type: 'code', value: 'ls -l\ncd ..' }] }] },
  ]);
  // A pretty-printed file's first line break is no line of the code, a subtype that is no language is left
  // out, an <ab> of another type is a paragraph, and a note holding code keeps its words.
  const read = fromTei(tei('<ab type="code" subtype="&quot;&gt;&lt;x">\n  a\n  b\n</ab><ab>plain\n words</ab><note type="info"><ab type="code">x = 1</ab></note>'));
  assert.equal(validate(read.doc).ok, true);
  assert.deepEqual(read.doc.blocks, [{ type: 'code', value: '  a\n  b' }, { type: 'paragraph', content: [t('plain words')] }, { type: 'callout', tone: 'info', content: [t('x = 1')] }]);
});

test('a footnote marker toTei writes twice reads back as its [n] both times, not a link to #fn-n', () => {
  const doc = { title: 'T', blocks: [{ type: 'paragraph', content: [t('Once[1], twice[1] and[2] again[2].')] }, { type: 'footnote', notes: [{ text: 'First.' }, { text: 'Second.' }] }] };
  const xml = toTei(doc);
  assert.ok(xml.includes('<ptr target="#fn-1"/>') && xml.includes('<ptr target="#fn-2"/>'), xml);
  const { doc: back, notices } = fromTei(xml);
  assert.deepEqual(back.blocks, doc.blocks);
  assert.deepEqual(notices, []);
  // A ptr to anything but a footnote read already stays a link: a section, an id no note has.
  const other = fromTei(tei('<div xml:id="s"><head>S</head><p>See <ptr target="#s"/> and <ptr target="#nope"/>.</p></div>'));
  assert.deepEqual(other.doc.blocks[1].content, [t('See '), { type: 'link', href: '#s', children: [t('#s')] }, t(' and '), { type: 'link', href: '#nope', children: [t('#nope')] }, t('.')]);
});

test('an ordered list toTei numbers from its start reads back at that start', () => {
  for (const start of [3, 0, -2, 1]) {
    const doc = { title: 'T', blocks: [{ type: 'list', ordered: true, ...(start !== 1 ? { start } : {}), items: [[t('one')], [t('two')]] }] };
    const xml = toTei(doc);
    assert.ok(xml.includes(`<item n="${start}">one</item><item n="${start + 1}">two</item>`), xml);
    const { doc: back, notices } = fromTei(xml);
    assert.equal(validate(back).ok, true);
    assert.deepEqual(notices, []);
    assert.deepEqual(back.blocks, doc.blocks, String(start));
  }
  // Only an ordered list's first item counts; an n that is no whole number, or on a bulleted list, is no start.
  const read = (body) => fromTei(tei(body)).doc.blocks[0];
  assert.deepEqual(read('<list type="ordered"><item n=" 5 ">a</item><item n="9">b</item></list>'), { type: 'list', ordered: true, start: 5, items: [[t('a')], [t('b')]] });
  assert.deepEqual(read('<list type="ordered"><item>a</item><item n="9">b</item></list>'), { type: 'list', ordered: true, items: [[t('a')], [t('b')]] });
  assert.deepEqual(read('<list rend="numbered"><item n="iv">a</item></list>'), { type: 'list', ordered: true, items: [[t('a')]] });
  assert.deepEqual(read('<list rend="bulleted"><item n="4">a</item></list>'), { type: 'list', items: [[t('a')]] });
  // Every safe integer is a start, 16 digits too; one past Number.MAX_SAFE_INTEGER is none.
  assert.equal(read('<list rend="numbered"><item n="1000000000000000">a</item></list>').start, 1_000_000_000_000_000);
  assert.equal(read('<list rend="numbered"><item n="9007199254740991">a</item></list>').start, Number.MAX_SAFE_INTEGER);
  assert.equal(read('<list rend="numbered"><item n="-9007199254740991">a</item></list>').start, -Number.MAX_SAFE_INTEGER);
  assert.equal('start' in read('<list rend="numbered"><item n="9007199254740992">a</item></list>'), false);
  assert.equal('start' in read(`<list rend="numbered"><item n="${'9'.repeat(400)}">a</item></list>`), false);
});

test('a numbered list of 20,000 items, each with its n, reads in under 1 s at its start', () => {
  const items = Array.from({ length: 20_000 }, (_, k) => `<item n="${k + 7}">w</item>`).join('');
  const { doc } = underBudget(1000, () => fromTei(tei(`<list rend="numbered">${items}</list>`)));
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.blocks[0].start, 7);
  assert.equal(doc.blocks[0].items.length, 20_000);
});

test('a code block of 100,000 spaces before its last character reads in under 1 s, every character kept', () => {
  const { doc } = underBudget(1000, () => fromTei(`<TEI><text><body><ab type="code">${' '.repeat(100_000)}x</ab></body></text></TEI>`));
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks, [{ type: 'code', value: `${' '.repeat(100_000)}x` }]);
});

test('a DOCTYPE entity is never expanded: a billion laughs is kept as written, one notice, in under 1 s', () => {
  const ents = ['<!ENTITY lol0 "lol">', ...Array.from({ length: 9 }, (_, k) => `<!ENTITY lol${k + 1} "${`&lol${k};`.repeat(10)}">`)].join('\n');
  const { doc, notices } = underBudget(1000, () => fromTei(`<!DOCTYPE TEI [\n${ents}\n]>\n${tei('<p>&lol9; &amp; &#65;</p>')}`));
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('&lol9; & A')] }]);
  assert.deepEqual(notices.map((n) => n.code), ['tei_entity_kept']);
});

test('addresses pass safeUrl and safeImageUrl; an image out of the folder is never kept', () => {
  const { doc, notices } = fromTei(tei('<p><ref target="javascript:alert(1)">bad</ref> <ref target="#{x}">sp</ref> <ptr target="data:text/html,x"/></p><figure><graphic url="../secret.png"/><head>c</head></figure><figure><graphic url="data:image/svg+xml,x"/></figure><figure><graphic url="/etc/x.png"/></figure>'));
  assert.equal(validate(doc).ok, true);
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(JSON.stringify(doc).includes('"src"'), false);
  assert.deepEqual(notices.map((n) => n.code), ['tei_image_dropped', 'tei_image_dropped', 'tei_image_dropped']);
});

test('a <ref> or <ptr> inside a <ref> is its words, never a link in a link; a link after it is its own', () => {
  const link = (href, ...children) => ({ type: 'link', href, children });
  const { doc, notices } = fromTei(tei('<p><ref target="https://a.example/">x <ref target="https://b.example/">y</ref> <hi rend="bold"><ref target="https://c.example/"/></hi> <ptr target="https://d.example/"/> <ref target="javascript:x">w</ref> z</ref> <ref target="https://e.example/">e</ref></p>'));
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks[0].content, [
    link('https://a.example/', t('x y '), strong(t('https://c.example/')), t(' https://d.example/ w z')),
    t(' '),
    link('https://e.example/', t('e')),
  ]);
});

test('tens of thousands of links inside one link read as its words in under 300 ms, each word kept once', () => {
  for (const [what, piece, word, count] of [
    ['60,000 ptr', '<ptr target="https://b.example/"/>', 'https://b.example/', 60_000],
    ['80,000 ptr and lb', '<ptr target="#x"/><lb/>', '#x\n', 80_000],
  ]) {
    const { doc, notices } = underBudget(300, () => fromTei(tei(`<p><ref target="https://a.example/">${piece.repeat(count)}</ref></p>`)));
    assert.equal(validate(doc).ok, true, what);
    assert.deepEqual(notices, [], what);
    assert.deepEqual(doc.blocks[0].content, [{ type: 'link', href: 'https://a.example/', children: [t(word.repeat(count))] }], what);
  }
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = fromTei(tei('<div><head>A &lt;script&gt;{y}</head><p>A { brace } and &lt;i&gt;a &lt; b &gt; c&lt;/i&gt; <hi rend="bold">&lt;u&gt;</hi>.</p></div>'));
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks[0].content, [t('A <script>{y}')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <i>a < b > c</i> '), strong(t('<u>')), t('.')]);
});

test('other elements keep their words with one notice per name', () => {
  const { doc, notices } = fromTei(tei('<p>A <persName>b</persName> <gap>c</gap> <gap>d</gap> <formula notation="MathML">e</formula></p><sp><p>f</p></sp>'));
  assert.deepEqual(doc.blocks.map((b) => strings(b.content).join('')), ['A b c d e', 'f']);
  assert.deepEqual(notices.map((n) => [n.code, n.element]), [['markup_kept_as_text', 'gap'], ['markup_kept_as_text', 'formula'], ['markup_kept_as_text', 'sp']]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph']);
  assert.deepEqual(format.ends, ['tei']);
  assert.equal(format.root('', 'tei'), true);
  assert.equal(fromTei('<article><p>x</p></article>').failure.kind, 'tei');
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['20,000 nested div', tei(`${'<div><head>s</head><p>x</p>'.repeat(20_000)}${'</div>'.repeat(20_000)}`), 'x'],
    ['100,000 nested hi', tei(`<p>${'<hi rend="bold">w '.repeat(100_000)}${'</hi>'.repeat(100_000)}</p>`), 'w'],
    ['a 5 MB text node', tei(`<p>${'word '.repeat(1_000_000)}</p>`), 'word'],
    ['a 3,000 by 3,000 table', tei(`<table><row role="label">${'<cell>h</cell>'.repeat(3000)}</row>${'<row><cell>c</cell></row>'.repeat(3000)}</table>`), 'c'],
  ];
  for (const [what, input, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromTei(input));
    assert.equal(validate(doc).ok, true, what);
    assert.ok(notices.some((n) => n.code === 'import_work_spent'), what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc.blocks).join(' ').includes(word), what);
  }
});

test('anything at all reads without throwing, as a valid doc or a failure', () => {
  for (const s of [undefined, '', '<', '<TEI', '<TEI>', '<TEI><text><body><div/><figure/><table/><list/><quote/><cit/><note/><note place="foot"/><ref/><ptr/><formula notation="TeX"/><lb/></body><back><listBibl/></back></text></TEI>', '<TEI><text><body><p>&#0;&#xD800;</p></body></text></TEI>']) {
    const { doc, failure } = fromTei(s);
    assert.ok(failure || validate(doc).ok, JSON.stringify(s) ?? 'undefined');
  }
});
