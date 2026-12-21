// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { fromOpml, toOpml } from './index.js';

const t = (value) => ({ type: 'text', value });

const WORKFLOWY = `<?xml version="1.0"?>
<opml version="2.0">
  <head>
    <title>Garden &amp; plans</title>
    <dateCreated>Mon, 30 Nov 2026 10:00:00 GMT</dateCreated>
  </head>
  <body>
    <outline text="Beds" _note="Start in spring.">
      <outline text="Dig the &lt;b&gt;rows&lt;/b&gt;" />
      <outline text="Soil">
        <outline text="Compost">
          <outline text="Leaves">
            <outline text="Oak" />
          </outline>
        </outline>
      </outline>
    </outline>
    <outline text="Tasks">
      <outline text="Buy seeds" _complete="true" />
      <outline text="Seed catalog" type="link" url="https://example.com/seeds" />
    </outline>
  </body>
</opml>
`;

test('a Workflowy OPML imports its title and date, two h2s, an h3, a note, marks, nested lists, a checklist and a link', () => {
  const { doc, notices } = fromOpml(WORKFLOWY);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Garden & plans');
  assert.deepEqual(doc.meta, { date: '2026-11-30' });
  const leaf = (value) => [t(value)];
  const nest = (value, list) => ({ content: [t(value)], children: [list] });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 2, content: [t('Beds')] },
    { type: 'paragraph', content: [t('Start in spring.')] },
    { type: 'list', ordered: false, items: [[t('Dig the '), { type: 'strong', children: [t('rows')] }]] },
    { type: 'heading', level: 3, content: [t('Soil')] },
    {
      type: 'list',
      ordered: false,
      items: [nest('Compost', { type: 'list', ordered: false, items: [nest('Leaves', { type: 'list', ordered: false, items: [leaf('Oak')] })] })],
    },
    { type: 'heading', level: 2, content: [t('Tasks')] },
    { type: 'list', ordered: false, task: true, items: [{ content: [t('Buy seeds')], checked: true }] },
    { type: 'list', ordered: false, items: [[{ type: 'link', href: 'https://example.com/seeds', children: [t('Seed catalog')] }]] },
  ]);
});

test('Markdown signs in outline text stay text, and OmniOutliner _status reads as a checklist', () => {
  const opml = '<opml><body><outline text="# not *a* heading [x]" _status="unchecked"/><outline text="done" _status="checked"/></body></opml>';
  const { doc } = fromOpml(opml);
  assert.deepEqual(doc.blocks, [
    { type: 'list', ordered: false, task: true, items: [{ content: [t('# not *a* heading [x]')], checked: false }, { content: [t('done')], checked: true }] },
  ]);
});

test('a file whose root is not <opml> is refused with a plain message, by fromOpml and by import', () => {
  assert.deepEqual(fromOpml('<html><body><p>hi</p></body></html>').failure, { kind: 'opml', message: 'not an OPML file: its root element is <html>, not <opml>' });
  assert.deepEqual(fromOpml('just words').failure, { kind: 'opml', message: 'not an OPML file: it has no <opml> root element' });
  assert.equal(importText('outline.opml', '<html></html>', { ids: true }).failure.kind, 'opml');
  const read = importText('outline.opml', WORKFLOWY);
  assert.equal(read.doc.title, 'Garden & plans');
  assert.equal(read.doc.blocks.filter((b) => b.type === 'heading' && b.level === 2).length, 2);
});

test('hostile OPML is cut by the work meter: 10,000 deep, a 500 kB line and 10,000 repeats each finish under 1 s', () => {
  const deep = `<opml><body>${'<outline text="x">'.repeat(10_000)}${'</outline>'.repeat(10_000)}</body></opml>`;
  const cut = underBudget(1000, () => fromOpml(deep));
  assert.ok(validate(cut.doc).ok);
  const codes = cut.notices.map((n) => n.code);
  assert.ok(codes.includes('import_work_spent'), codes.join());
  assert.ok(codes.includes('nesting_flattened'), codes.join());

  const long = underBudget(1000, () => fromOpml(`<opml><body><outline text="${'word '.repeat(100_000)}"/></body></opml>`));
  assert.ok(validate(long.doc).ok);
  assert.equal(long.doc.blocks[0].type, 'list');

  // Each item is charged OUTLINE_WORK, so 10,000 short ones pass the budget: the rest is one paragraph, every word kept.
  const many = underBudget(1000, () => fromOpml(`<opml><body>${'<outline text="a"/>'.repeat(10_000)}</body></opml>`));
  assert.ok(validate(many.doc).ok);
  assert.ok(many.notices.some((n) => n.code === 'import_work_spent'), many.notices.map((n) => n.code).join());
  assert.ok(many.doc.blocks[0].items.length < 10_000);
  assert.equal(JSON.stringify(many.doc).match(/\ba\b/g).length, 10_000);
});

test('a tiny budget cuts the parse, and the rest of the outline is kept as one plain paragraph', () => {
  const opml = `<opml><body>${Array.from({ length: 50 }, (_, i) => `<outline text="item ${i}"/>`).join('\n')}</body></opml>`;
  const { doc, notices } = fromOpml(opml, { budget: 500 });
  assert.ok(validate(doc).ok);
  assert.ok(notices.some((n) => n.code === 'import_work_spent'));
  assert.ok(JSON.stringify(doc).includes('item 49'));
});

test('an outline text\'s own HTML references are read: &amp;lt; is a <, &amp;amp; an &, &amp;copy; a sign, while its tags stay marks', () => {
  const opml = '<opml><body><outline text="H"><outline text="a &amp;lt;div&amp;gt; b"/><outline text="AT&amp;amp;T &amp;copy; &amp;#60;3"/><outline text="&lt;i&gt;x&lt;/i&gt; &amp;lt;i&amp;gt;y"/></outline></body></opml>';
  const { doc, notices } = fromOpml(opml);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 2, content: [t('H')] },
    { type: 'list', ordered: false, items: [[t('a <div> b')], [t('AT&T \u00a9 <3')], [{ type: 'em', children: [t('x')] }, t(' <i>y')]] },
  ]);
});

test('a heading whose only block is a paragraph reads back as that heading and paragraph, not one list item of both', () => {
  // toOpml writes the paragraph as the heading's _note on an outline with no children.
  const sent = {
    blocks: [
      { type: 'heading', level: 2, content: [t('Beds')] },
      { type: 'heading', level: 3, content: [t('Soil')] },
      { type: 'paragraph', content: [t('Loam.')] },
      { type: 'heading', level: 2, content: [t('Summary')] },
      { type: 'paragraph', content: [t('All done.')] },
      { type: 'paragraph', content: [t('See you.')] },
    ],
  };
  const out = toOpml(sent);
  assert.ok(out.includes('<outline text="Summary" _heading="true" _note="All done.&#10;&#10;See you."/>'), out);
  const { doc, notices } = fromOpml(out);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks, sent.blocks);
});

test('an outliner\'s leaf with a _note and no _heading mark stays an item of its list, at the top level and one down', () => {
  const items = '<outline text="A"/><outline text="B" _note="Detail"/><outline text="C"/>';
  const list = { type: 'list', ordered: false, items: [[t('A')], [t('B Detail')], [t('C')]] };
  const top = fromOpml(`<opml><body>${items}</body></opml>`);
  assert.ok(validate(top.doc).ok, JSON.stringify(validate(top.doc)));
  assert.deepEqual(top.doc.blocks, [list]);
  const under = fromOpml(`<opml><body><outline text="H">${items}</outline></body></opml>`);
  assert.ok(validate(under.doc).ok, JSON.stringify(validate(under.doc)));
  assert.deepEqual(under.doc.blocks, [{ type: 'heading', level: 2, content: [t('H')] }, list]);
  // The mark is what makes a heading of a leaf: with it, B is an h3 and its note a paragraph.
  const marked = fromOpml('<opml><body><outline text="H"><outline text="B" _heading="true" _note="Detail"/></outline></body></opml>');
  assert.deepEqual(marked.doc.blocks, [
    { type: 'heading', level: 2, content: [t('H')] },
    { type: 'heading', level: 3, content: [t('B')] },
    { type: 'paragraph', content: [t('Detail')] },
  ]);
});

test('an empty item over a nested list stays that item with its children, at the top level and under a heading, with or without a _note', () => {
  // toOpml writes the empty item as an outline with text="" holding the nested list's outlines.
  const inner = { type: 'list', ordered: false, items: [[t('b')]] };
  const empty = { content: [], children: [inner] };
  const sent = {
    blocks: [
      { type: 'list', ordered: false, items: [empty] },
      { type: 'heading', level: 2, content: [t('H')] },
      { type: 'list', ordered: false, items: [[t('a')], empty, [t('c')]] },
    ],
  };
  const out = toOpml(sent);
  assert.ok(out.includes('<outline text="">\n      <outline text="b"/>\n    </outline>'), out);
  const { doc, notices } = fromOpml(out);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks, sent.blocks);
  // A wordless outline with a note stays one item: its note is its words, as "B Detail" is a worded
  // item's, and its children stay its children, at the top level and between items under a heading.
  const kids = [{ type: 'list', ordered: false, items: [[t('k')]] }];
  const noted = fromOpml('<opml><body><outline text="" _note="n&#10;&#10;m"><outline text="k"/></outline></body></opml>');
  assert.ok(validate(noted.doc).ok, JSON.stringify(validate(noted.doc)));
  assert.deepEqual(noted.notices, []);
  assert.deepEqual(noted.doc.blocks, [{ type: 'list', ordered: false, items: [{ content: [t('n m')], children: kids }] }]);
  const between = fromOpml('<opml><body><outline text="H"><outline text="a"/><outline text="" _note="n"><outline text="k"/></outline><outline text="c"/></outline></body></opml>');
  assert.ok(validate(between.doc).ok, JSON.stringify(validate(between.doc)));
  assert.deepEqual(between.notices, []);
  assert.deepEqual(between.doc.blocks, [
    { type: 'heading', level: 2, content: [t('H')] },
    { type: 'list', ordered: false, items: [[t('a')], { content: [t('n')], children: kids }, [t('c')]] },
  ]);
});

test('10,000 wordless outlines each over one item finish under 1 s, cut by the meter with every word kept', () => {
  const opml = `<opml><body>${'<outline text=""><outline text="w"/></outline>'.repeat(10_000)}</body></opml>`;
  const { doc, notices } = underBudget(1000, () => fromOpml(opml));
  assert.ok(validate(doc).ok);
  assert.ok(notices.some((n) => n.code === 'import_work_spent'), notices.map((n) => n.code).join());
  assert.ok(doc.blocks[0].items[0].children, JSON.stringify(doc.blocks[0].items[0]));
  assert.equal(JSON.stringify(doc).match(/\bw\b/g).length, 10_000);
});
