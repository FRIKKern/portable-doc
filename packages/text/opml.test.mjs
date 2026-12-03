// SPDX-License-Identifier: Apache-2.0
// toOpml: sections nest as outlines, paragraphs are notes, checklist items keep _status, a lone link
// is type="link", every value is escaped for XML, a big doc is written fast, and fromOpml reads every
// shared case back with each word of its outlines.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { fromOpml, toOpml, toPlainText } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const h2 = (value) => ({ type: 'heading', level: 2, content: [t(value)] });

/** Whether `xml` is well formed as this writer writes it: tags nested and closed, attribute values quoted, no raw < or a bare & in text or a value. */
function wellFormed(xml) {
  const stack = [];
  const bareAmp = /&(?!(?:amp|lt|gt|quot|apos|#\d+);)/;
  for (const [token] of xml.replace(/^<\?xml version="1\.0" encoding="UTF-8"\?>\n/, '').matchAll(/<[^>]*>|[^<]+/g)) {
    if (!token.startsWith('<')) {
      if (bareAmp.test(token)) return false;
      continue;
    }
    const close = /^<\/([A-Za-z][\w.-]*)>$/.exec(token);
    if (close) {
      if (stack.pop() !== close[1]) return false;
      continue;
    }
    const open = /^<([A-Za-z][\w.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>$/.exec(token);
    if (!open || bareAmp.test(open[2])) return false;
    if (!open[3]) stack.push(open[1]);
  }
  return stack.length === 0;
}

const DOC = {
  title: 'Garden & plans',
  meta: { date: '2026-11-30' },
  blocks: [
    h2('Beds'),
    p('Start in spring.'),
    {
      type: 'list',
      ordered: false,
      items: [{ content: [t('Dig rows')], children: [{ type: 'list', ordered: false, task: true, items: [{ content: [t('Buy seeds')], checked: true }, { content: [t('Water')], checked: false }] }] }],
    },
    h2('Links'),
    p('Read first.'),
    { type: 'list', ordered: false, items: [[{ type: 'link', href: 'https://example.com/seeds', children: [t('Seed catalog')] }]] },
  ],
};

const OPML = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head>
    <title>Garden &amp; plans</title>
    <dateCreated>Mon, 30 Nov 2026 00:00:00 GMT</dateCreated>
  </head>
  <body>
    <outline text="Beds" _note="Start in spring.">
      <outline text="Dig rows">
        <outline text="Buy seeds" _status="checked"/>
        <outline text="Water" _status="unchecked"/>
      </outline>
    </outline>
    <outline text="Links" _note="Read first.">
      <outline text="Seed catalog" type="link" url="https://example.com/seeds"/>
    </outline>
  </body>
</opml>
`;

test('a doc with a title, two h2 sections with notes, a nested checklist and a link writes this OPML, well formed, that fromOpml reads', () => {
  const out = toOpml(DOC);
  assert.equal(out, OPML);
  assert.ok(wellFormed(out));
  const { doc, failure } = fromOpml(out);
  assert.equal(failure, undefined);
  assert.equal(doc.title, 'Garden & plans');
  assert.deepEqual(doc.meta, { date: '2026-11-30' });
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'heading' && b.level === 2).map((b) => b.content), [[t('Beds')], [t('Links')]]);
});

test('a paragraph at the top, or after an outline with children, is an outline of its own; a sub-heading nests in its section', () => {
  const blocks = [p('Intro.'), { type: 'list', items: [{ content: [t('A')], children: [{ type: 'list', items: [[t('B')]] }] }] }, p('After.'), h2('Two'), { type: 'heading', level: 3, content: [t('Three')] }, p('Deep.'), h2('Next')];
  const body = toOpml(blocks).split('\n').slice(5, -3);
  assert.deepEqual(body, [
    '    <outline text="Intro."/>',
    '    <outline text="A">',
    '      <outline text="B"/>',
    '    </outline>',
    '    <outline text="After."/>',
    '    <outline text="Two">',
    '      <outline text="Three" _note="Deep."/>',
    '    </outline>',
    '    <outline text="Next"/>',
  ]);
});

test('a heading holding & < " and a note holding a line break are escaped in their attributes, and make no element', () => {
  const out = toOpml({ title: 'A </title><x> & "b"', blocks: [h2('Fish & <chips> "now" ]]> -->'), p('one\ntwo <script>alert(1)</script>')] });
  assert.ok(wellFormed(out));
  assert.match(out, /<title>A &lt;\/title&gt;&lt;x&gt; &amp; &quot;b&quot;<\/title>/);
  assert.match(out, / text="Fish &amp; &lt;chips&gt; &quot;now&quot; \]\]&gt; --&gt;"/);
  assert.match(out, / _note="one&#10;two &lt;script&gt;alert\(1\)&lt;\/script&gt;"/);
  assert.equal(out.match(/<outline/g).length, 1);
  assert.doesNotMatch(out, /<(?:x|script|chips)\b/);
});

test('a 2 MB doc of nested lists, its words holding markup, is written under 1 s of CPU, an outline for each item', () => {
  const words = ' <b>&amp;</b> "quoted" words to fill the line of this item'.repeat(2);
  const item = (s, kids) => ({ content: [t(`${s}${words}`)], ...(kids ? { children: [{ type: 'list', items: kids }] } : {}) });
  const blocks = Array.from({ length: 4000 }, (_, i) => ({ type: 'list', items: [item(`a${i}`, [item(`b${i}`, [item(`c${i}`), item(`d${i}`)])])] }));
  assert.ok(JSON.stringify(blocks).length > 2_000_000);
  const out = underBudget(1000, () => toOpml(blocks));
  assert.equal(out.match(/<outline /g).length, 16_000);
  assert.ok(out.includes(' text="d3999 &lt;b&gt;&amp;amp;&lt;/b&gt; &quot;quoted&quot; words'));
});

// An outline's words as fromOpml keeps them: its references read, then anything between < and > (a
// tag fromOpml reads as a mark or drops) and an entity it reads as a character left out.
const ATTR = / (?:text|_note)="([^"]*)"/g;
const XML = { amp: '&', lt: '<', gt: '>', quot: '"' };
const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
const outlineWords = (opml) =>
  [...opml.matchAll(ATTR)].flatMap(([, v]) =>
    wordsIn(
      v
        .replace(/&(amp|lt|gt|quot|#\d+);/g, (_, e) => XML[e] ?? String.fromCodePoint(Number(e.slice(1))))
        .replace(/<[^<>]*>/g, ' ')
        .replace(/&[a-z#][a-z0-9]{1,31};/gi, ' '),
    ),
  );

test('every shared case written as OPML reads back with fromOpml, keeping each word of its outlines', async () => {
  let read = 0;
  const lost = [];
  for (const { folder, name, blocks } of await fixtureCases()) {
    if (JSON.stringify(blocks).length > KEEP_BYTES) continue;
    const opml = toOpml(blocks);
    const { doc, failure } = fromOpml(opml);
    assert.equal(failure, undefined, `${folder} ${name}`);
    const back = new Set(wordsIn(`${doc.title ?? ''}\n${toPlainText(doc.blocks)}`));
    const gone = [...new Set(outlineWords(opml).filter((w) => !back.has(w)))];
    if (gone.length) lost.push(`${folder} ${name}: ${gone.slice(0, 5).join(', ')}`);
    read++;
  }
  // No skip-pass (Z8): most cases are read.
  assert.ok(read > 300, `${read} cases`);
  assert.deepEqual(lost.slice(0, 10), [], `${lost.length} cases lose words`);
});
