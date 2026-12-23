// SPDX-License-Identifier: Apache-2.0
// fromJats: a JATS article reads as a doc with its front matter as meta, its addresses pass safeUrl and
// safeImageUrl, a DOCTYPE's entities are never expanded, the words stay words, and hostile inputs end on the
// work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { format } from './formats/jats.js';
import { fromJats } from './jats-import.js';

const t = (value) => ({ type: 'text', value });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);
const article = (body, back = '') => `<article><front><article-meta><title-group><article-title>T</article-title></title-group></article-meta></front><body>${body}</body>${back}</article>`;

const ARTICLE = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE article PUBLIC "-//NLM//DTD JATS (Z39.96) Journal Archiving and Interchange DTD v1.3 20210610//EN" "JATS-archivearticle1-3.dtd">
<article xmlns:xlink="http://www.w3.org/1999/xlink" xml:lang="en">
<front><journal-meta><journal-title-group><journal-title>Field Notes</journal-title></journal-title-group></journal-meta>
<article-meta>
  <title-group><article-title>Tents in the <italic>rain</italic></article-title></title-group>
  <contrib-group>
    <contrib contrib-type="author"><name><surname>Example</surname><given-names>Ada</given-names></name></contrib>
    <contrib contrib-type="author"><string-name>Bo Sample</string-name></contrib>
    <contrib contrib-type="editor"><name><surname>Editor</surname><given-names>Ed</given-names></name></contrib>
  </contrib-group>
  <pub-date pub-type="epub"><day>5</day><month>12</month><year>2026</year></pub-date>
  <abstract><title>Abstract</title><p>Dry tents <bold>last</bold>.</p><p>Wet ones do not.</p></abstract>
  <kwd-group><kwd>tents</kwd><kwd>rain</kwd></kwd-group>
</article-meta></front>
<body>
<sec id="s1"><title>Set up</title>
  <p>Read <bold>this</bold>, <italic>that</italic>, <monospace>pegs()</monospace>, H<sub>2</sub>O and x<sup>2</sup>; see <ext-link ext-link-type="uri" xlink:href="https://example.com/tents">the site</ext-link>, <xref ref-type="fig" rid="f1">Figure 1</xref> and <xref ref-type="bibr" rid="r1">[1]</xref>.<xref ref-type="fn" rid="fn1">a</xref></p>
  <sec id="s1a"><title>Pegs</title>
    <list list-type="order"><list-item><p>one</p></list-item><list-item><p>two</p><list list-type="bullet"><list-item><p>inner</p></list-item></list></list-item></list>
    <disp-quote><p>Pitch it high.</p><attrib>A guide</attrib></disp-quote>
    <code language="python">pitch(tent)
stake(4)</code>
    <disp-formula id="e1"><tex-math>E = mc^2</tex-math></disp-formula>
    <p>Inline <inline-formula><tex-math>a+b</tex-math></inline-formula> math.<fn id="fn2"><p>An inline note.</p></fn></p>
  </sec>
</sec>
<fig id="f1"><label>Figure 1</label><caption><title>A tent.</title><p>Pitched.</p></caption><graphic xlink:href="tent.png"><alt-text>A tent</alt-text></graphic></fig>
<table-wrap id="t1"><label>Table 1</label><caption><p>Gear.</p></caption><table><thead><tr><th>Item</th><th>Count</th></tr></thead><tbody><tr><td>Peg</td><td><bold>8</bold></td></tr></tbody></table></table-wrap>
</body>
<back>
<fn-group><fn id="fn1"><label>1</label><p>The <italic>first</italic> note.</p></fn></fn-group>
<ref-list><title>References</title>
  <ref id="r1"><mixed-citation>Example A. Tents. <italic>Field Notes</italic>. 2026;1:2.</mixed-citation></ref>
  <ref id="r2"><element-citation><person-group><name><surname>Sample</surname></name></person-group><article-title>Rain</article-title><year>2025</year></element-citation></ref>
</ref-list>
</back>
</article>
`;

test('a JATS article reads to its meta, sections, marks, links, figure, table, lists, quote, code, math, notes and references', () => {
  const { doc, notices } = fromJats(ARTICLE);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Tents in the rain');
  assert.deepEqual(doc.meta, { lang: 'en', author: ['Ada Example', 'Bo Sample'], date: '2026-12-05', description: 'Dry tents last. Wet ones do not.', tags: ['tents', 'rain'] });
  const [h1, p, h2, list, quote, code, eq, inline, fig, table, refsHead, refs, notes] = doc.blocks;
  assert.deepEqual(h1, { type: 'heading', level: 2, content: [t('Set up')], id: 's1' });
  assert.deepEqual(p.content, [
    t('Read '), { type: 'strong', children: [t('this')] }, t(', '), { type: 'em', children: [t('that')] }, t(', '), { type: 'code', value: 'pegs()' },
    t(', H'), { type: 'text', value: '2', marks: ['sub'] }, t('O and x'), { type: 'text', value: '2', marks: ['sup'] }, t('; see '),
    { type: 'link', href: 'https://example.com/tents', children: [t('the site')] }, t(', '), { type: 'link', href: '#f1', children: [t('Figure 1')] }, t(' and '),
    { type: 'link', href: '#r1', children: [t('[1]')] }, t('.[1]'),
  ]);
  assert.deepEqual(h2, { type: 'heading', level: 3, content: [t('Pegs')], id: 's1a' });
  assert.deepEqual(list, { type: 'list', ordered: true, items: [[t('one')], { content: [t('two')], children: [{ type: 'list', items: [[t('inner')]] }] }] });
  assert.deepEqual(quote, { type: 'blockquote', content: [t('Pitch it high.')], attribution: 'A guide' });
  assert.deepEqual(code, { type: 'code', value: 'pitch(tent)\nstake(4)', lang: 'python' });
  assert.deepEqual(eq, { type: 'equation', tex: 'E = mc^2', display: true, id: 'e1' });
  assert.deepEqual(inline.content, [t('Inline '), { type: 'code', value: 'a+b' }, t(' math.[2]')]);
  assert.deepEqual(fig, { type: 'figure', caption: 'Figure 1 A tent. Pitched.', child: { type: 'image', src: './tent.png', alt: 'A tent' }, id: 'f1' });
  assert.deepEqual(table, { type: 'figure', caption: 'Table 1 Gear.', id: 't1', child: { type: 'table', head: [[t('Item')], [t('Count')]], rows: [[[t('Peg')], [{ type: 'strong', children: [t('8')] }]]] } });
  assert.deepEqual(refsHead, { type: 'heading', level: 2, content: [t('References')] });
  assert.deepEqual(refs, { type: 'list', ordered: true, items: [[t('Example A. Tents. Field Notes. 2026;1:2.')], [t('Sample Rain 2025')]] });
  assert.deepEqual(notes, { type: 'footnote', notes: [{ text: 'The first note.' }, { text: 'An inline note.' }] });
  assert.equal(doc.blocks.length, 13);
});

test('a DOCTYPE entity is never expanded: a billion laughs is kept as written, one notice, in under 1 s', () => {
  const ents = ['<!ENTITY lol0 "lol">', ...Array.from({ length: 9 }, (_, k) => `<!ENTITY lol${k + 1} "${`&lol${k};`.repeat(10)}">`)].join('\n');
  const { doc, notices } = underBudget(1000, () => fromJats(`<!DOCTYPE article [\n${ents}\n]>\n${article('<p>&lol9; &amp; &#65;</p>')}`));
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('&lol9; & A')] }]);
  assert.deepEqual(notices.map((n) => n.code), ['jats_entity_kept']);
});

test('addresses pass safeUrl and safeImageUrl; an image out of the folder is never kept', () => {
  const { doc, notices } = fromJats(article('<p><ext-link xlink:href="javascript:alert(1)">bad</ext-link> <xref rid="{x}">sp</xref></p><fig><graphic xlink:href="../secret.png"/></fig><graphic xlink:href="data:image/svg+xml,x"/><graphic xlink:href="/etc/x.png"/>'));
  assert.equal(validate(doc).ok, true);
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(JSON.stringify(doc).includes('"src"'), false);
  assert.deepEqual(notices.map((n) => n.code), ['jats_image_dropped', 'jats_image_dropped', 'jats_image_dropped']);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = fromJats(article('<sec><title>A &lt;script&gt;{y}</title><p>A { brace } and &lt;i&gt;a &lt; b &gt; c&lt;/i&gt; <bold>&lt;u&gt;</bold>.</p></sec>'));
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks[0].content, [t('A <script>{y}')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <i>a < b > c</i> '), { type: 'strong', children: [t('<u>')] }, t('.')]);
});

test('other elements keep their words with one notice per name', () => {
  const { doc, notices } = fromJats(article('<p>A <named-content>b</named-content> <glyph>c</glyph> <glyph>d</glyph></p><speech><p>e</p></speech>'));
  assert.deepEqual(doc.blocks.map((b) => strings(b.content).join('')), ['A b c d', 'e']);
  assert.deepEqual(notices.map((n) => [n.code, n.element]), [['markup_kept_as_text', 'glyph'], ['markup_kept_as_text', 'speech']]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph']);
  assert.deepEqual(format.ends, ['nxml', 'jats']);
  assert.equal(fromJats('<book><p>x</p></book>').failure.kind, 'jats');
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['20,000 nested sec', article(`${'<sec><title>s</title><p>x</p>'.repeat(20_000)}${'</sec>'.repeat(20_000)}`), 'x'],
    ['100,000 nested italic', article(`<p>${'<italic>w '.repeat(100_000)}${'</italic>'.repeat(100_000)}</p>`), 'w'],
    ['a 5 MB text node', article(`<p>${'word '.repeat(1_000_000)}</p>`), 'word'],
    ['a 3,000 by 3,000 table', article(`<table-wrap><table><thead><tr>${'<th>h</th>'.repeat(3000)}</tr></thead><tbody>${'<tr><td>c</td></tr>'.repeat(3000)}</tbody></table></table-wrap>`), 'c'],
  ];
  for (const [what, input, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromJats(input));
    assert.equal(validate(doc).ok, true, what);
    assert.ok(notices.some((n) => n.code === 'import_work_spent'), what);
    assert.equal(doc.blocks.at(-1).type === 'paragraph' || doc.blocks.at(-1).type === 'footnote', true, what);
    assert.ok(strings(doc.blocks).join(' ').includes(word), what);
  }
});

test('code and preformat with a long run of spaces inside read in linear time, the run kept and only the end trimmed', () => {
  const run = ' \t\n'.repeat(20_000);
  for (const name of ['code', 'preformat']) {
    const { doc, notices } = underBudget(100, () => fromJats(article(`<${name}>a${run}b \n\t </${name}>`)));
    assert.deepEqual(notices, [], name);
    assert.equal(doc.blocks.length, 1, name);
    assert.equal(doc.blocks[0].type, 'code', name);
    assert.equal(doc.blocks[0].value, `a${run}b`, name);
  }
});

test('anything at all reads without throwing, as a valid doc or a failure', () => {
  for (const s of [undefined, '', '<', '<article', '<article>', '<article><body><sec/><fig/><table-wrap/><list/><disp-quote/><code/><disp-formula/><fn/><xref/><ext-link/><graphic/></body><back><ref-list/></back></article>', '<article><body><p>&#0;&#xD800;</p></body></article>']) {
    const { doc, failure } = fromJats(s);
    assert.ok(failure || validate(doc).ok, JSON.stringify(s) ?? 'undefined');
  }
});

test('a list lettered or numbered in Roman reads as a numbered list, as order does; bullet and simple stay bullets', () => {
  const list = (type) => `<list list-type="${type}"><list-item><p>one</p></list-item><list-item><p>two</p></list-item></list>`;
  const types = ['order', 'alpha-lower', 'alpha-upper', 'roman-lower', 'roman-upper', 'bullet', 'simple'];
  const { doc, notices } = fromJats(article(types.map(list).join('')));
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  const items = [[t('one')], [t('two')]];
  assert.deepEqual(doc.blocks, [
    ...Array.from({ length: 5 }, () => ({ type: 'list', ordered: true, items })),
    { type: 'list', items },
    { type: 'list', items },
  ]);
});

test('marked kids side by side read as one run, so <bold>ab</bold><bold>cd</bold> is one bold abcd, not two', () => {
  const para = (inner) => {
    const { doc, notices } = fromJats(article(`<p>${inner}</p>`));
    assert.equal(validate(doc).ok, true, inner);
    assert.deepEqual(notices, [], inner);
    return doc.blocks[0].content;
  };
  const words = (v) => [t(v)];
  const cases = [
    ['<bold>ab</bold><bold>cd</bold>', [{ type: 'strong', children: words('abcd') }]],
    ['<italic>ab</italic><italic>cd</italic>', [{ type: 'em', children: words('abcd') }]],
    ['<monospace>ab</monospace><monospace>cd</monospace>', [{ type: 'code', value: 'abcd' }]],
    ['<monospace>a`b</monospace><monospace>cd</monospace>', [{ type: 'code', value: 'a`bcd' }]],
    ['<underline>ab</underline><underline>cd</underline>', [{ type: 'underline', children: words('abcd') }]],
    ['<strike>ab</strike><strike>cd</strike>', [{ type: 'strikethrough', children: words('abcd') }]],
    ['<bold>ab</bold><b>cd</b>', [{ type: 'strong', children: words('abcd') }]],
    ['<italic>ab</italic><i>cd</i>', [{ type: 'em', children: words('abcd') }]],
    ['<bold>a</bold><bold></bold><bold>b</bold>', [{ type: 'strong', children: words('ab') }]],
    ['<bold>ab</bold> <bold>cd</bold>', [{ type: 'strong', children: words('ab') }, t(' '), { type: 'strong', children: words('cd') }]],
    ['<bold><italic>a</italic></bold><bold><italic>b</italic></bold>', [{ type: 'strong', children: [{ type: 'em', children: words('ab') }] }]],
    ['<bold><monospace>a</monospace></bold><bold><monospace>b</monospace></bold>', [{ type: 'strong', children: [{ type: 'code', value: 'ab' }] }]],
    ['<sup>ab</sup><sup>cd</sup>', [{ ...t('abcd'), marks: ['sup'] }]],
    ['<sub>ab</sub><sub>cd</sub>', [{ ...t('abcd'), marks: ['sub'] }]],
    // An empty kid between two of the one kind is dropped: the two still read as one run.
    ['<bold>a</bold><italic/><bold>b</bold>', [{ type: 'strong', children: words('ab') }]],
    ['<italic><monospace>a</monospace></italic><bold/><italic><monospace>b</monospace></italic>', [{ type: 'em', children: [{ type: 'code', value: 'ab' }] }]],
    ['<bold>a</bold><bold/><italic/><bold>b</bold>', [{ type: 'strong', children: words('ab') }]],
    // A kid that has only empty kids of its own is empty too, at any depth.
    ['<bold>a</bold><italic><bold/></italic><bold>b</bold>', [{ type: 'strong', children: words('ab') }]],
    ['<bold>a</bold><italic><monospace/></italic><bold>b</bold>', [{ type: 'strong', children: words('ab') }]],
    ['<italic><monospace>a</monospace></italic><bold><italic/></bold><italic><monospace>b</monospace></italic>', [{ type: 'em', children: [{ type: 'code', value: 'ab' }] }]],
    ['<bold>a</bold><italic><bold><italic/></bold></italic><bold>b</bold>', [{ type: 'strong', children: words('ab') }]],
    // A different mark between: never merged.
    ['<bold>a</bold><italic>b</italic><bold>c</bold>', [{ type: 'strong', children: words('a') }, { type: 'em', children: words('b') }, { type: 'strong', children: words('c') }]],
  ];
  for (const [inner, content] of cases) assert.deepEqual(para(inner), content, inner);
  const { doc } = fromJats(article(`<sec id="s"><title><monospace>q</monospace><monospace>r</monospace></title><p>w</p></sec>`));
  assert.deepEqual(doc.blocks[0], { type: 'heading', level: 2, content: [{ type: 'code', value: 'qr' }], id: 's' });
});

test('50,000 marked kids side by side read as one run in linear time', () => {
  for (const [name, type, hasChildren] of [['bold', 'strong', true], ['italic', 'em', true], ['monospace', 'code', false]]) {
    const inner = `<${name}>a</${name}>`.repeat(50_000);
    const { doc, notices } = underBudget(3000, () => fromJats(article(`<p>${inner}</p>`)));
    assert.equal(validate(doc).ok, true, name);
    assert.deepEqual(notices, [], name);
    const content = doc.blocks[0].content;
    assert.equal(content.length, 1, name);
    const run = content[0];
    assert.equal(run.type, type, name);
    if (hasChildren) {
      assert.equal(run.children.length, 1, name);
      assert.equal(run.children[0].value, 'a'.repeat(50_000), name);
    } else {
      assert.equal(run.value, 'a'.repeat(50_000), name);
    }
  }
});

/** The blocks the import command reads from a body, valid. */
const imported = (body) => {
  const { doc, notices } = importText('a.nxml', article(body));
  assert.equal(validate(doc).ok, true, body);
  return { blocks: doc.blocks, notices };
};
const p = (value) => ({ type: 'paragraph', content: [t(value)] });

test('a quote keeps the words of every block in it: a table and its caption, a formula, code and a nested list', () => {
  const { blocks, notices } = imported('<disp-quote><p>Before</p><table-wrap><label>Table 1</label><caption><p>Gear</p></caption><table><thead><tr><th>Item</th></tr></thead><tbody><tr><td>Peg</td></tr></tbody></table></table-wrap><disp-formula><tex-math>a+b</tex-math></disp-formula><code>go()\nstop()</code><list><list-item><p>one</p><list><list-item><p>inner</p></list-item></list></list-item><list-item><p>two</p></list-item></list><attrib>A guide</attrib></disp-quote>');
  assert.deepEqual(notices, []);
  assert.deepEqual(blocks, [{ type: 'blockquote', content: [t('Before Table 1 Gear Item Peg '), { type: 'code', value: 'a+b' }, t(' '), { type: 'code', value: 'go() stop()' }, t(' one inner two')], attribution: 'A guide' }]);
});

test('the source under a figure or a table is a paragraph after it, as is anything else the figure holds', () => {
  const { blocks, notices } = imported('<fig><label>Figure 1</label><graphic xlink:href="a.png"/><p>Seen from the south.</p><attrib>Photo: Kari</attrib></fig><table-wrap><caption><p>Gear</p></caption><table><tbody><tr><td>Peg</td></tr></tbody></table><table-wrap-foot><p>Counted twice.</p></table-wrap-foot><attrib>Source: the shop</attrib></table-wrap>');
  assert.deepEqual(notices, []);
  assert.deepEqual(blocks, [
    { type: 'figure', caption: 'Figure 1', child: { type: 'image', src: './a.png' } },
    p('Seen from the south.'),
    p('Photo: Kari'),
    { type: 'figure', caption: 'Gear', child: { type: 'table', rows: [[[t('Peg')]]] } },
    p('Counted twice.'),
    p('Source: the shop'),
  ]);
});

test('the title of a box, a list, a list of terms, a verse or a group of notes is a paragraph where it stands; a section keeps its title once', () => {
  const read = (body) => imported(body).blocks;
  assert.deepEqual(read('<boxed-text><label>Box 1</label><caption><title>Key points</title></caption><p>Drink.</p><attrib>The ranger</attrib></boxed-text>'), [p('Box 1 Key points'), p('Drink.'), p('The ranger')]);
  assert.deepEqual(read('<list><title>Pack</title><list-item><p>Rope</p></list-item></list>'), [p('Pack'), { type: 'list', items: [[t('Rope')]] }]);
  assert.deepEqual(read('<def-list><title>Words</title><term-head>Word</term-head><def-head>Meaning</def-head><def-item><term>Peg</term><def><p>A pin</p></def></def-item></def-list>'), [
    p('Words'), p('Word'), p('Meaning'), { type: 'list', items: [{ content: [t('Peg')], children: [p('A pin')] }] },
  ]);
  const verse = imported('<verse-group><title>Rain</title><verse-line>It falls</verse-line> <verse-line>all day</verse-line><attrib>Bo</attrib></verse-group>');
  assert.deepEqual(verse.blocks, [p('Rain'), p('It falls all day'), p('Bo')]);
  assert.deepEqual(verse.notices.map((n) => n.element), ['verse-group', 'verse-line']);
  assert.deepEqual(read('<fn-group><title>Competing interests</title><fn><p>None.</p></fn></fn-group>'), [p('Competing interests'), { type: 'footnote', notes: [{ text: 'None.' }] }]);
  assert.deepEqual(read('<sec><title>Gear</title><p>Rope</p></sec>'), [{ type: 'heading', level: 2, content: [t('Gear')] }, p('Rope')]);
});
