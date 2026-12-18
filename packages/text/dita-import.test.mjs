// SPDX-License-Identifier: Apache-2.0
// fromDita reads a DITA topic, concept, task or reference; what toDita writes reads back with its words; a
// conref and a DOCTYPE's entities are never resolved; hostile inputs end on the work meter in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { importText } from '../cli/commands/import.js';
import { fromDita, toDita } from './index.js';

const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);
const find = (doc, type) => doc.blocks.filter((b) => b.type === type);

const TASK = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE task PUBLIC "-//OASIS//DTD DITA Task//EN" "task.dtd">
<task id="plant" xml:lang="en-US">
  <title>Plant the <i>beds</i></title>
  <shortdesc>How to plant beans in spring.</shortdesc>
  <prolog><author>Ada Field</author><critdates><created date="2024-03-01"/><revised modified="2024-04-02"/></critdates></prolog>
  <taskbody>
    <context><p>Read <xref href="soil.dita#soil/ph">the soil topic</xref> and <xref href="https://example.com/beans" scope="external">the guide</xref>.</p></context>
    <section id="tools"><title>Tools</title><p>A <b>spade</b>.</p></section>
    <steps>
      <step><cmd>Dig the <uicontrol>Bed</uicontrol>.</cmd><info><p>Use <codeph>spade -d</codeph>.</p></info></step>
      <step><cmd>Water it.</cmd></step>
    </steps>
    <result>
      <note type="warning"><p>Cover the beds.</p></note>
      <codeblock outputclass="language-python">plant("bean", rows=4)</codeblock>
      <table><tgroup cols="2"><thead><row><entry>Bed</entry><entry>Rows</entry></row></thead><tbody><row><entry>Bean</entry><entry>4</entry></row></tbody></tgroup></table>
      <image href="img/beds.png" placement="break"><alt>The beds</alt></image>
    </result>
  </taskbody>
</task>
`;

test('a task topic imports its title, prolog, shortdesc, a section, steps with info, a warning, code, a CALS table, xrefs and an image', () => {
  const { doc, notices } = fromDita(TASK);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Plant the beds');
  assert.deepEqual(doc.meta, { lang: 'en-US', author: 'Ada Field', date: '2024-03-01', modified: '2024-04-02' });
  assert.deepEqual(doc.blocks[0], { type: 'paragraph', content: [{ type: 'text', value: 'How to plant beans in spring.' }] });
  const links = JSON.stringify(doc.blocks[1]);
  assert.match(links, /"type":"link","href":"\.\/soil\.dita#soil\/ph"/);
  assert.match(links, /"type":"link","href":"https:\/\/example\.com\/beans"/);
  assert.deepEqual(find(doc, 'heading'), [{ type: 'heading', level: 2, id: 'tools', content: [{ type: 'text', value: 'Tools' }] }]);
  const [steps] = find(doc, 'list');
  assert.equal(steps.ordered, true);
  assert.equal(steps.items.length, 2);
  assert.match(JSON.stringify(steps.items[0]), /"type":"strong","children":\[\{"type":"text","value":"Bed"\}\].*Use .*"type":"code","value":"spade -d"/);
  const [warning] = find(doc, 'callout');
  assert.equal(warning.tone, 'warning');
  assert.match(JSON.stringify(warning), /Cover the beds\./);
  assert.deepEqual(find(doc, 'code'), [{ type: 'code', value: 'plant("bean", rows=4)', lang: 'python' }]);
  const [table] = find(doc, 'table');
  assert.deepEqual(table.head, [[{ type: 'text', value: 'Bed' }], [{ type: 'text', value: 'Rows' }]]);
  assert.deepEqual(table.rows, [[[{ type: 'text', value: 'Bean' }], [{ type: 'text', value: '4' }]]]);
  assert.deepEqual(find(doc, 'image'), [{ type: 'image', src: './img/beds.png', alt: 'The beds' }]);
});

test('import reads a .dita file; a .dita file with another root fails', () => {
  assert.equal(importText('plant.dita', TASK).doc.title, 'Plant the beds');
  assert.deepEqual(importText('notes.dita', '<html/>').failure, { kind: 'dita', message: 'not a DITA topic: its root element is <html>, not topic, concept, task or reference' });
  const concept = fromDita('<concept id="c"><title>Soil</title><conbody><simpletable><sthead><stentry>pH</stentry></sthead><strow><stentry>6.5</stentry></strow></simpletable><sl><sli>Loam</sli></sl></conbody></concept>');
  assert.equal(concept.doc.title, 'Soil');
  assert.deepEqual(find(concept.doc, 'table')[0].head, [[{ type: 'text', value: 'pH' }]]);
  assert.equal(find(concept.doc, 'list').length, 1);
});

test('a conref and DOCTYPE entities are never resolved; an unknown element keeps its words; unsafe addresses are words', () => {
  const xml = `<?xml version="1.0"?>
<!DOCTYPE topic [
  <!ENTITY secret SYSTEM "file:///etc/passwd">
  <!ENTITY name "Expanded">
]>
<topic id="t"><title>T</title><body><p conref="common.dita#c/warn"/><p>A &secret; and &name; and &#65;&lt; <gadget>odd</gadget></p>
<p><xref href="javascript:alert(1)">bad</xref></p><image href="../up.png" alt="up"/><image href="/etc/x.png"/></body></topic>`;
  const { doc, notices } = fromDita(xml);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [{ type: 'text', value: 'A &secret; and &name; and A< odd' }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'bad' }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'up' }] },
  ]);
  assert.deepEqual(notices.map((n) => [n.code, n.ref ?? n.element]), [
    ['dita_conref_kept', 'common.dita#c/warn'],
    ['markup_kept_as_text', 'gadget'],
    ['dita_image_dropped', undefined],
    ['dita_image_dropped', undefined],
    ['dita_entity_kept', undefined],
  ]);
});

test('every shared case written by toDita imports back with every word its text holds', async () => {
  let seen = 0;
  for (const { name, blocks } of await fixtureCases()) {
    seen++;
    const out = toDita({ blocks });
    const written = new Set(wordsIn(out.replace(/<[^<>]*>/g, ' ')));
    const { doc, failure } = fromDita(out);
    assert.equal(failure, undefined, name);
    assert.equal(validate(doc).ok, true, name);
    const back = new Set(wordsIn(strings(doc).join(' ')));
    const lost = [...new Set(wordsIn(strings(blocks).join(' ')))].filter((w) => written.has(w) && !back.has(w));
    assert.deepEqual(lost, [], name);
  }
  assert.ok(seen > 100, 'no shared cases');
});

test('a space a mark or a link starts or ends with stays a word gap, so what toDita writes reads back with its words apart', () => {
  const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
  const link = { type: 'link', attrs: { href: 'https://example.com/guide' } };
  const blocks = [
    { type: 'paragraph', content: [t('Say '), t('hello ', ['strong']), t('world,'), t(' then', ['em']), t(' go '), t('struck ', ['s']), t('on.')] },
    { type: 'paragraph', content: [t('Read '), t('the guide ', [link]), t('now.')] },
  ];
  const out = toDita({ blocks });
  assert.match(out, /<b>hello <\/b>world,<i> then<\/i> go <line-through>struck <\/line-through>on\./);
  assert.match(out, /the guide <\/xref>now\./);
  const { doc, notices } = fromDita(out);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  const [first, second] = doc.blocks.slice(1);
  assert.deepEqual(first.content, [
    { type: 'text', value: 'Say ' },
    { type: 'strong', children: [{ type: 'text', value: 'hello' }] },
    { type: 'text', value: ' world, ' },
    { type: 'em', children: [{ type: 'text', value: 'then' }] },
    { type: 'text', value: ' go ' },
    { type: 'strikethrough', children: [{ type: 'text', value: 'struck' }] },
    { type: 'text', value: ' on.' },
  ]);
  assert.deepEqual(second.content, [
    { type: 'text', value: 'Read ' },
    { type: 'link', href: 'https://example.com/guide', children: [{ type: 'text', value: 'the guide' }] },
    { type: 'text', value: ' now.' },
  ]);

  // Written by hand: a codeph, an xref, a q, a <link> with a spaced linktext, and an all-space mark between words.
  const hand = fromDita('<topic><title>H</title><body><p>Run<codeph> ls </codeph>then<b> </b>wait<xref href="#t/x"> here </xref>ok<q> so </q>it</p><ul><li><link href="https://example.com/a"><linktext>A doc </linktext></link></li></ul></body></topic>').doc;
  assert.equal(hand.blocks[0].content.map((n) => n.value ?? n.children.map((k) => k.value).join('')).join(''), 'Run ls then wait here ok “so” it');
  assert.match(JSON.stringify(hand.blocks[1]), /"value":"A doc"/);
});

test('hostile DITA ends in under 1 s: a billion laughs kept as written, 50,000 nested sections and a 10,000 by 10,000 table on the budget notice', () => {
  const ents = ['<!ENTITY lol0 "lol">', ...Array.from({ length: 9 }, (_, k) => `<!ENTITY lol${k + 1} "${`&lol${k};`.repeat(10)}">`)].join('\n');
  const laughs = underBudget(1000, () => fromDita(`<!DOCTYPE topic [\n${ents}\n]>\n<topic><title>L</title><body><p>&lol9;</p></body></topic>`));
  assert.deepEqual(laughs.doc.blocks, [{ type: 'paragraph', content: [{ type: 'text', value: '&lol9;' }] }]);
  assert.deepEqual(laughs.notices.map((n) => n.code), ['dita_entity_kept']);

  const hostile = [
    ['50,000 nested sections', `<topic><title>D</title><body>${'<section><title>s</title><p>x'.repeat(50_000)}${'</p></section>'.repeat(50_000)}</body></topic>`, 'x'],
    ['a 10,000 by 10,000 table', `<topic><title>W</title><body><p>before</p><table><tgroup cols="10000"><thead><row>${'<entry>h</entry>'.repeat(10_000)}</row></thead><tbody>${'<row><entry>c</entry></row>'.repeat(10_000)}</tbody></tgroup></table></body></topic>`, 'c'],
  ];
  for (const [what, input, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromDita(input));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(wordsIn(strings(doc.blocks.at(-1)).join(' ')).includes(word), what);
  }
});

test('a code block holding a long run of spaces reads in linear time, and reads back exact', () => {
  // Column-aligned code: 100,000 spaces between two words. Trimming its end with /\s+$/ tried each space as a start.
  const value = `name${' '.repeat(100_000)}value\nnext  line`;
  const out = toDita({ blocks: [{ type: 'code', lang: 'text', value }] });
  const { doc, notices } = underBudget(250, () => fromDita(out));
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks, [{ type: 'code', value, lang: 'text' }]);
  assert.ok(validate(doc).ok);
});

test('anything at all reads without throwing, as a valid doc or a failure', () => {
  for (const s of [undefined, '', '<', '<topic', '<topic>', '<topic><title>', '<task><taskbody><steps><step/></steps>', '<topic><body><table><tgroup/></table><note/><codeblock/><fig/><lq/><image/><xref/><fn/></body></topic>', '<topic><body><p>&#0;&#xD800;</p></body></topic>']) {
    const { doc, failure } = fromDita(s);
    assert.ok(failure || validate(doc).ok, JSON.stringify(s) ?? 'undefined');
  }
});

test("a quote's cite reads back as its cite, not as italic words inside the quote", () => {
  const quote = (cite, words = 'To be.') => ({ type: 'blockquote', content: [{ type: 'text', value: words }], ...(cite === undefined ? {} : { cite }) });
  // toDita writes the cite as a last <p><cite>; a cite that looks like markup, XML or a dash stays as written.
  for (const b of [quote('Hamlet, Act 3'), quote('*x* [y] `z` <a> & b'), quote('— Bob'), quote(undefined, 'Said — with a dash')]) {
    const { doc, notices } = fromDita(toDita({ blocks: [b] }));
    assert.deepEqual(notices, []);
    assert.deepEqual(doc.blocks.filter((x) => x.type === 'blockquote'), [b], JSON.stringify(b));
    assert.equal(validate(doc).ok, true);
  }

  // Written by hand: a cite after several paragraphs; a quote of only a cite, a cite holding markup and a <p>
  // with words beside its cite keep their words in the quote, as before.
  const hand = (lq) => fromDita(`<topic><title>H</title><body><lq>${lq}</lq></body></topic>`).doc.blocks;
  assert.deepEqual(hand('<p>One.</p><p>Two.</p>\n  <p> <cite>Ada</cite> </p>\n'), [{ type: 'blockquote', content: [{ type: 'text', value: 'One. Two.' }], cite: 'Ada' }]);
  assert.deepEqual(hand('<p><cite>Ada</cite></p>'), [{ type: 'blockquote', content: [{ type: 'em', children: [{ type: 'text', value: 'Ada' }] }] }]);
  assert.deepEqual(hand('<p>One.</p><p><cite><b>Ada</b></cite></p>'), [{ type: 'blockquote', content: [{ type: 'text', value: 'One. ' }, { type: 'em', children: [{ type: 'strong', children: [{ type: 'text', value: 'Ada' }] }] }] }]);
  // Words after the <p><cite> in the quote: the cite is not last, so it keeps its place among the words.
  assert.deepEqual(hand('<p><cite>Ada</cite></p>Etterpå'), [{ type: 'blockquote', content: [{ type: 'em', children: [{ type: 'text', value: 'Ada' }] }, { type: 'text', value: ' Etterpå' }] }]);
  assert.deepEqual(hand('<p>Før</p><p><cite>Ada</cite></p>Etterpå'), [{ type: 'blockquote', content: [{ type: 'text', value: 'Før ' }, { type: 'em', children: [{ type: 'text', value: 'Ada' }] }, { type: 'text', value: ' Etterpå' }] }]);
  assert.deepEqual(hand('<p>One.</p><p><cite>Ada</cite> wrote</p>'), [{ type: 'blockquote', content: [{ type: 'text', value: 'One. ' }, { type: 'em', children: [{ type: 'text', value: 'Ada' }] }, { type: 'text', value: ' wrote' }] }]);
});

test('20,000 cited quotes and one quote of 50,000 paragraphs read in linear time', () => {
  const many = toDita({ blocks: Array.from({ length: 20_000 }, (_, k) => ({ type: 'blockquote', content: [{ type: 'text', value: `q${k}` }], cite: `c${k}` })) });
  const a = underBudget(1000, () => fromDita(many));
  assert.equal(validate(a.doc).ok, true);
  assert.deepEqual(a.notices, []);
  const quotes = find(a.doc, 'blockquote');
  assert.equal(quotes.length, 20_000);
  assert.equal(quotes.filter((q, k) => q.cite === `c${k}` && q.content[0].value === `q${k}`).length, 20_000);

  const long = `<topic><title>L</title><body><lq>${'<p>w</p>'.repeat(50_000)}<p><cite>Ada</cite></p></lq></body></topic>`;
  const b = underBudget(1000, () => fromDita(long));
  assert.deepEqual(b.notices, []);
  assert.deepEqual(b.doc.blocks, [{ type: 'blockquote', content: [{ type: 'text', value: Array(50_000).fill('w').join(' ') }], cite: 'Ada' }]);
});

test('marked runs side by side read back as their words, no *, ~ or ` added', () => {
  const words = (value) => [{ type: 'text', value }];
  const para = (p) => {
    const { doc, notices } = fromDita(`<topic id="t"><title>T</title><body><p>${p}</p></body></topic>`);
    assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
    assert.deepEqual(notices, []);
    return doc.blocks[0].content;
  };
  const cases = [
    ['<codeph>ab</codeph><codeph>cd</codeph> end', [{ type: 'code', value: 'abcd' }, ...words(' end')]],
    ['<codeph>a`b</codeph><filepath>cd</filepath>', [{ type: 'code', value: 'a`bcd' }]],
    ['<b>ab</b><uicontrol>cd</uicontrol>', [{ type: 'strong', children: words('abcd') }]],
    ['<i>ab</i><cite>cd</cite>', [{ type: 'em', children: words('abcd') }]],
    ['<line-through>ab</line-through><line-through>cd</line-through>', [{ type: 'strikethrough', children: words('abcd') }]],
    ['<b>ab</b><b></b><b>cd</b>', [{ type: 'strong', children: words('abcd') }]],
    ['x<b> ab</b><b>cd </b>y', [...words('x '), { type: 'strong', children: words('abcd') }, ...words(' y')]],
    ['<b>a<i>b</i></b><b>cd</b>', [{ type: 'strong', children: [...words('a'), { type: 'em', children: words('b') }, ...words('cd')] }]],
    ['<b>ab</b> <b>cd</b>', [{ type: 'strong', children: words('ab') }, ...words(' '), { type: 'strong', children: words('cd') }]],
    ['<i><codeph>a</codeph></i><i><codeph>b</codeph></i>', [{ type: 'em', children: [{ type: 'code', value: 'ab' }] }]],
    ['<b><i>a</i></b><uicontrol><i>b</i> c</uicontrol>', [{ type: 'strong', children: [{ type: 'em', children: words('ab') }, ...words(' c')] }]],
    ['<b>x</b><i>y</i><codeph>q</codeph><tt>r</tt>', [{ type: 'strong', children: words('x') }, { type: 'em', children: words('y') }, { type: 'code', value: 'qr' }]],
  ];
  for (const [p, content] of cases) assert.deepEqual(para(p), content, p);
  // Inside a merged run each element is still read once: its conref noted, its footnote numbered once.
  const one = fromDita('<topic><title>T</title><body><p><b conref="c.dita#c/x">ab</b><b>c<fn>n</fn></b></p></body></topic>');
  assert.deepEqual(one.doc.blocks, [
    { type: 'paragraph', content: [{ type: 'strong', children: words('abc[1]') }] },
    { type: 'footnote', notes: [{ text: 'n' }] },
  ]);
  assert.deepEqual(one.notices.map((n) => [n.code, n.ref, n.count]), [['dita_conref_kept', 'c.dita#c/x', 1]]);
  const { doc } = fromDita('<topic><title>T</title><body><section><title><codeph>q</codeph><codeph>r</codeph></title><p>w</p></section></body></topic>');
  assert.deepEqual(doc.blocks[0], { type: 'heading', level: 2, content: [{ type: 'code', value: 'qr' }] });
});

test('50,000 marked runs side by side are read in linear time, as one run', () => {
  for (const [el, type] of [['b', 'strong'], ['i', 'em'], ['codeph', 'code']]) {
    const { doc } = underBudget(3000, () => fromDita(`<topic><title>T</title><body><p>${`<${el}>a</${el}>`.repeat(50_000)}</p></body></topic>`));
    assert.ok(validate(doc).ok);
    const [run, ...more] = doc.blocks[0].content;
    assert.equal(more.length, 0);
    assert.equal(run.type, type);
    assert.equal(type === 'code' ? run.value : run.children[0].value, 'a'.repeat(50_000));
  }
});
