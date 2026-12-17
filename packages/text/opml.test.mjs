// SPDX-License-Identifier: Apache-2.0
// toOpml writes a doc as an OPML 2.0 outline: headings nest by level, list items are nested
// outlines, a paragraph under a heading is its _note, a checked item carries _status, one link
// has its address in url. A small XML reader below parses each output, so markup a word made
// would fail to parse or show up as an element; fromOpml reads it back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { fromOpml, toOpml } from './index.js';
import { inlineText } from './inline.js';

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s) => {
  assert.doesNotMatch(s.replace(/&(?:amp|lt|gt|quot|apos|#\d+);/g, ''), /[<&]/, `a bare < or & in ${s}`);
  return s.replace(/&(amp|lt|gt|quot|apos|#\d+);/g, (_, e) => ENTITY[e] ?? String.fromCodePoint(Number(e.slice(1))));
};
// A start tag, an end tag, an empty tag or text; anything else is no XML.
const TOKEN = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>|([^<]+)/y;
/** The one root element of an XML document, as { name, attrs, children }: tags closed in order, text and attributes unescaped. */
function parse(xml) {
  const head = '<?xml version="1.0" encoding="UTF-8"?>\n';
  assert.ok(xml.startsWith(head), 'the XML declaration');
  const body = xml.slice(head.length);
  const doc = { children: [] };
  const open = [doc];
  for (let at = 0; at < body.length; at = TOKEN.lastIndex) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(body);
    assert.ok(m, `not XML at ${body.slice(at, at + 40)}`);
    const [, close, name, attrs, empty, chars] = m;
    if (chars !== undefined) open.at(-1).children.push(unescape(chars));
    else if (close) assert.equal(open.pop().name, name, 'tags close in order');
    else {
      const el = { name, attrs: Object.fromEntries([...attrs.matchAll(/([\w:.-]+)="([^"]*)"/g)].map(([, k, v]) => [k, unescape(v)])), children: [] };
      open.at(-1).children.push(el);
      if (!empty) open.push(el);
    }
  }
  assert.equal(open.length, 1, 'every element closed');
  const roots = doc.children.filter((c) => typeof c !== 'string');
  assert.equal(roots.length, 1, 'one root');
  return roots[0];
}
const kids = (el) => el.children.filter((c) => typeof c !== 'string');
/** Every element named `name` in `el`, `el` too, in document order. */
const all = (el, name) => [...(el.name === name ? [el] : []), ...kids(el).flatMap((c) => all(c, name))];

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const link = (href) => [{ type: 'link', attrs: { href } }];

const DOC = {
  title: 'Garden plan',
  meta: { date: '2026-11-30' },
  blocks: [
    h(2, 'Beds'),
    p(t('Start in spring.')),
    p(t('Water at dawn.')),
    {
      type: 'list',
      task: true,
      items: [
        { content: [t('Dig the rows')], checked: true, children: [{ type: 'list', items: [[t('North bed')], [t('South bed')]] }] },
        { content: [t('Buy seeds')] },
      ],
    },
    h(2, 'Reading'),
    p(t('Notes on '), t('the seed catalog', link('https://example.com/seeds')), t('.')),
    h(3, 'Tools'),
    { type: 'list', items: [[t('Spade')]] },
    p(t('See '), t('the shed', link('https://example.com/shed'))),
    { type: 'code', lang: 'sh', value: 'water --at 06:00\n' },
  ],
};

const WANT = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head>
    <title>Garden plan</title>
    <dateCreated>2026-11-30</dateCreated>
  </head>
  <body>
    <outline text="Beds" _note="Start in spring.&#10;&#10;Water at dawn.">
      <outline text="Dig the rows" _status="checked">
        <outline text="North bed"/>
        <outline text="South bed"/>
      </outline>
      <outline text="Buy seeds" _status="unchecked"/>
    </outline>
    <outline text="Reading" _note="Notes on the seed catalog (https://example.com/seeds).">
      <outline text="Tools">
        <outline text="Spade"/>
        <outline text="See the shed" type="link" url="https://example.com/shed"/>
        <outline text="water --at 06:00"/>
      </outline>
    </outline>
  </body>
</opml>
`;

test('a doc with a title, two h2 sections with paragraphs and a nested checklist writes the OPML outline, which parses as XML', () => {
  const out = toOpml(DOC);
  assert.equal(out, WANT);
  const opml = parse(out);
  assert.deepEqual([opml.name, opml.attrs.version], ['opml', '2.0']);
  assert.deepEqual(all(opml, 'outline').map((o) => o.attrs.text), ['Beds', 'Dig the rows', 'North bed', 'South bed', 'Buy seeds', 'Reading', 'Tools', 'Spade', 'See the shed', 'water --at 06:00']);
  assert.equal(all(opml, 'outline')[0].attrs._note, 'Start in spring.\n\nWater at dawn.');
});

test('fromOpml reads the outline back: the title and date, the headings by level, the notes and the checked item', () => {
  const { doc, failure } = fromOpml(toOpml(DOC));
  assert.equal(failure, undefined);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.equal(doc.title, 'Garden plan');
  assert.equal(doc.meta?.date, '2026-11-30');
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'heading').map((b) => [b.level, inlineText(b.content)]), [[2, 'Beds'], [2, 'Reading'], [3, 'Tools']]);
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'paragraph').slice(0, 2).map((b) => inlineText(b.content)), ['Start in spring.', 'Water at dawn.']);
  const checklist = doc.blocks.find((b) => b.type === 'list' && b.task === true);
  assert.deepEqual(checklist.items.map((i) => [inlineText(i.content), i.checked]), [['Dig the rows', true], ['Buy seeds', false]]);
});

test('every shared case writes an outline that parses as XML and that fromOpml reads back as a valid doc', async () => {
  const cases = await fixtureCases();
  assert.ok(cases.length > 390, `${cases.length} cases`);
  for (const { name, blocks } of cases) {
    const out = toOpml(blocks);
    assert.equal(parse(out).name, 'opml', name);
    const { doc, failure } = fromOpml(out);
    assert.equal(failure, undefined, name);
    assert.ok(validate(doc).ok, `${name}: ${JSON.stringify(validate(doc).errors?.slice(0, 2))}`);
  }
});

test('a heading holding & < " is escaped in the text attribute, as are a title, a note and an address: no word makes an element', () => {
  const words = 'A & B < "C" ]]> <outline text="x"/> &amp;';
  const out = toOpml({ title: words, meta: { date: words }, blocks: [p(t('link', link('https://example.com/?a=1&b="2"'))), h(2, words), p(t(words))] });
  // The text attribute is inline HTML, so the tag-like < and the reference-like & are escaped there first.
  assert.ok(out.includes('text="A &amp; B &lt; &quot;C&quot; ]]&gt; &amp;lt;outline text=&quot;x&quot;/&gt; &amp;amp;amp;"'), out);
  const opml = parse(out);
  assert.equal(all(opml, 'title')[0].children.join(''), words);
  assert.equal(all(opml, 'dateCreated')[0].children.join(''), words);
  const outlines = all(opml, 'outline');
  assert.deepEqual(outlines.map((o) => o.attrs.text), ['link', 'A & B < "C" ]]> &lt;outline text="x"/> &amp;amp;']);
  assert.deepEqual([outlines[0].attrs.type, outlines[0].attrs.url], ['link', 'https://example.com/?a=1&b="2"']);
  assert.equal(outlines[1].attrs._note, words);
});

test('a 2 MB doc of nested lists of markup is written in under 1 s of CPU, and parses', () => {
  const evil = '<x a="1"> & ]]> "q" [1] ';
  const blocks = [];
  for (let i = 0, size = 0; size < 2e6; i++, size += 200) {
    blocks.push({ type: 'list', task: i % 2 === 0, items: [{ content: [t(`${evil}${i}`)], checked: i % 4 === 0, children: [{ type: 'list', items: [[t(`${evil}a${i}`)], [t(`${evil}b${i}`)]] }] }] });
  }
  const out = underBudget(1000, () => toOpml({ title: evil, blocks }));
  const opml = parse(out);
  const outlines = all(opml, 'outline');
  assert.equal(outlines.length, blocks.length * 3);
  assert.equal(outlines[0].attrs.text, `${evil.replace('<x', '&lt;x')}0`);
  assert.equal(outlines.filter((o) => o.attrs._status === 'checked').length, Math.ceil(blocks.length / 4));
});

test('words that look like HTML read back as written: a tag-like < and a reference-like & in a text attribute are its HTML escapes', () => {
  const said = ['use <div> here', 'press <b>bold</b> and <code>x</code>', 'a <br> b', 'AT&T, &amp; and &copy; 2026', 'x < y > z & w', '<em>'];
  const doc = { blocks: [h(2, 'Tags <i>in</i> a heading'), { type: 'list', items: said.map((s) => [t(s)]) }, h(2, 'Linked'), { type: 'list', items: [[t('<u>see</u>', link('https://example.com/'))]] }] };
  const out = toOpml(doc);
  assert.ok(out.includes('text="use &amp;lt;div&gt; here"'), out);
  const { doc: back, failure } = fromOpml(out);
  assert.equal(failure, undefined);
  assert.ok(validate(back).ok, JSON.stringify(validate(back)));
  assert.deepEqual(back.blocks, [
    { type: 'heading', level: 2, content: [t('Tags <i>in</i> a heading')] },
    { type: 'list', ordered: false, items: said.map((s) => [t(s)]) },
    { type: 'heading', level: 2, content: [t('Linked')] },
    { type: 'list', ordered: false, items: [[{ type: 'link', href: 'https://example.com/', children: [t('<u>see</u>')] }]] },
  ]);
});
