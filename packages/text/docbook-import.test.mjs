// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { goldenBlocks } from './golden-reads.mjs';
import { fromDocBook, toDocBook } from './index.js';

const ARTICLE = `<?xml version="1.0" encoding="utf-8"?>
<article xmlns="http://docbook.org/ns/docbook" xmlns:xlink="http://www.w3.org/1999/xlink" version="5.0">
  <info>
    <title>Garden &amp; beds</title>
    <author><personname><firstname>Ada</firstname> <surname>Field</surname></personname></author>
  </info>
  <section xml:id="setup">
    <title>Setup</title>
    <para>Read <link linkend="soil">the soil part</link> and <emphasis role="strong">water</emphasis> with <literal>hose -f</literal>.<footnote><para>Rain counts.</para></footnote></para>
    <itemizedlist>
      <listitem><para>Dig</para></listitem>
      <listitem><para>Plant</para></listitem>
    </itemizedlist>
    <section xml:id="soil">
      <title>Soil</title>
      <informaltable>
        <tgroup cols="2">
          <thead><row><entry>Bed</entry><entry>Rows</entry></row></thead>
          <tbody><row><entry>Bean</entry><entry>4</entry></row></tbody>
        </tgroup>
      </informaltable>
      <programlisting language="python">plant("bean", rows=4)</programlisting>
      <warning><title>Frost</title><para>Cover the beds.</para></warning>
      <figure><title>The beds</title><mediaobject><imageobject><imagedata fileref="img/beds.png"/></imageobject></mediaobject></figure>
      <orderedlist startingnumber="3"><listitem><para>Third</para></listitem></orderedlist>
    </section>
  </section>
</article>
`;

const find = (doc, type) => doc.blocks.filter((b) => b.type === type);

test('a DocBook article imports its title, author, sections with ids, a link, marks, lists, a table, code, a warning, a figure and a footnote', () => {
  const { doc, notices } = fromDocBook(ARTICLE);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Garden & beds');
  assert.equal(doc.meta.author, 'Ada Field');
  assert.deepEqual(find(doc, 'heading').map((h) => [h.level, h.id, h.content.map((c) => c.value).join('')]), [[2, 'setup', 'Setup'], [3, 'soil', 'Soil']]);
  const text = JSON.stringify(doc.blocks[1]);
  assert.match(text, /"type":"link","href":"#soil"/);
  assert.match(text, /"type":"strong","children":\[\{"type":"text","value":"water"\}\]/);
  assert.match(text, /"type":"code","value":"hose -f"/);
  const [bullets, numbered] = find(doc, 'list');
  assert.equal(bullets.ordered, false);
  assert.equal(bullets.items.length, 2);
  assert.equal(numbered.ordered, true);
  assert.equal(numbered.start, 3);
  const [table] = find(doc, 'table');
  assert.deepEqual(table.head, [[{ type: 'text', value: 'Bed' }], [{ type: 'text', value: 'Rows' }]]);
  assert.deepEqual(table.rows, [[[{ type: 'text', value: 'Bean' }], [{ type: 'text', value: '4' }]]]);
  assert.deepEqual(find(doc, 'code'), [{ type: 'code', value: 'plant("bean", rows=4)', lang: 'python' }]);
  const [warning] = find(doc, 'callout');
  assert.equal(warning.tone, 'warning');
  assert.equal(warning.title, 'Frost');
  assert.match(JSON.stringify(warning), /Cover the beds\./);
  const [image] = find(doc, 'image');
  assert.equal(image.src, './img/beds.png');
  assert.equal(image.alt, 'The beds');
  const [notes] = find(doc, 'footnote');
  assert.deepEqual(notes.notes, [{ text: 'Rain counts.' }]);
  assert.equal(doc.blocks.at(-1).type, 'footnote');
});

test('import reads a .dbk file and a .xml file with a DocBook root; any other .xml imports as before', () => {
  assert.equal(importText('guide.dbk', ARTICLE).doc.title, 'Garden & beds');
  assert.equal(importText('guide.xml', ARTICLE, { ids: true }).doc.title, 'Garden & beds');
  assert.equal(importText('guide.dbk', '<html><body/></html>').failure.kind, 'docbook');
  assert.equal(importText('notes.xml', '<notes>plain words</notes>').failure, undefined);
  assert.deepEqual(fromDocBook('<html/>').failure, { kind: 'docbook', message: 'not a DocBook file: its root element is <html>, not article, book, chapter or section' });
  const book = fromDocBook('<book><title>Manual</title><chapter><title>One</title><para>Hi</para></chapter></book>');
  assert.equal(book.doc.title, 'Manual');
  assert.deepEqual(book.doc.blocks[0], { type: 'heading', level: 2, content: [{ type: 'text', value: 'One' }] });
});

test('a DOCTYPE is never read: its external and internal entities stay as written, and no file or address is touched', () => {
  const xml = `<?xml version="1.0"?>
<!DOCTYPE article [
  <!ENTITY secret SYSTEM "file:///etc/passwd">
  <!ENTITY remote SYSTEM "https://example.com/x.ent">
  <!ENTITY name "Expanded">
]>
<article><para>A &secret; and &remote; and &name; and &#65;&lt;</para></article>`;
  const { doc, notices } = fromDocBook(xml);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [{ type: 'text', value: 'A &secret; and &remote; and &name; and A<' }] }]);
  assert.deepEqual(notices.map((n) => n.code), ['docbook_doctype_ignored', 'docbook_entity_kept']);
});

test('an unknown element keeps its words with one notice per name, and an outside fileref is dropped', () => {
  const xml = '<article><para>a <gadget>b</gadget> c <gadget>d</gadget></para><mediaobject><imageobject><imagedata fileref="../up.png"/></imageobject><textobject><phrase>Up</phrase></textobject></mediaobject></article>';
  const { doc, notices } = fromDocBook(xml);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [{ type: 'text', value: 'a b c d' }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'Up' }] },
  ]);
  assert.deepEqual(notices.map((n) => [n.code, n.element]), [['markup_kept_as_text', 'gadget'], ['docbook_image_dropped', undefined]]);
});

test('hostile DocBook is cut by the work meter: a billion-laughs file, 10,000 deep and a huge text node each finish under 2 s', () => {
  // 2 s, not 1 s: one of these three took 1.03 s of CPU on a loaded CI runner; an uncut expansion or parse would take far longer.
  const ents = ['<!ENTITY lol0 "lol">', ...Array.from({ length: 9 }, (_, k) => `<!ENTITY lol${k + 1} "${`&lol${k};`.repeat(10)}">`)].join('\n');
  const laughs = underBudget(2000, () => fromDocBook(`<!DOCTYPE article [\n${ents}\n]>\n<article><para>&lol9;</para></article>`));
  assert.ok(validate(laughs.doc).ok);
  assert.deepEqual(laughs.doc.blocks, [{ type: 'paragraph', content: [{ type: 'text', value: '&lol9;' }] }]);

  const deep = underBudget(2000, () => fromDocBook(`<article>${'<section><para>x'.repeat(10_000)}${'</para></section>'.repeat(10_000)}</article>`));
  assert.ok(validate(deep.doc).ok);
  const codes = deep.notices.map((n) => n.code);
  assert.ok(codes.includes('import_work_spent'), codes.join());
  assert.ok(codes.includes('nesting_flattened'), codes.join());

  const huge = underBudget(2000, () => fromDocBook(`<article><section><title>T</title><para>${'word '.repeat(1_000_000)}</para></section></article>`));
  assert.ok(validate(huge.doc).ok);
  assert.ok(huge.notices.some((n) => n.code === 'import_work_spent'));
  assert.ok(JSON.stringify(huge.doc).includes('word word'));
});

test('toDocBook then fromDocBook keeps the goldens of each block type DocBook holds, as a valid doc', () => {
  const TYPES = ['callout', 'code', 'list', 'paragraph', 'table', 'heading'];
  const blocks = TYPES.flatMap((t) => goldenBlocks(new Set([t])).filter((g) => g.file === `${t}.golden.json`).map((g) => g.block));
  assert.equal(blocks.length, TYPES.length);
  const { doc, failure } = fromDocBook(toDocBook({ title: 'Round & trip', blocks }));
  assert.equal(failure, undefined);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Round & trip');
  for (const type of TYPES) assert.ok(find(doc, type).length, `a ${type} block`);
  const text = JSON.stringify(doc);
  for (const words of ['Heads up', 'This is a warning callout body.', 'def hello do', 'First point', 'The render path', 'Phoenix', 'React']) assert.ok(text.includes(words), words);
  assert.equal(find(doc, 'callout')[0].tone, 'warning');
});

test('a note marked twice keeps both markers: the footnoteref toDocBook writes reads back as the same note', () => {
  const doc = {
    blocks: [
      { type: 'paragraph', content: [{ type: 'text', value: 'Rain [1] and snow [1] and hail [2].' }] },
      { type: 'footnote', notes: [{ text: 'Water.' }, { text: 'Ice.' }] },
    ],
  };
  const xml = toDocBook(doc);
  assert.match(xml, /<footnoteref linkend="fn-1"\/>/);
  const back = fromDocBook(xml).doc;
  assert.deepEqual(back.blocks, doc.blocks);
  assert.ok(validate(back).ok, JSON.stringify(validate(back)));

  // A footnoteref before its footnote takes the note's number; one naming no footnote is nothing.
  const ahead = fromDocBook('<article><para>First <footnoteref linkend="n"/> then <footnote xml:id="n"><para>Note.</para></footnote>, none <footnoteref linkend="gone"/>, last <footnote><para>Two.</para></footnote>.</para></article>').doc;
  assert.deepEqual(ahead.blocks, [
    { type: 'paragraph', content: [{ type: 'text', value: 'First [1] then [1], none , last [2].' }] },
    { type: 'footnote', notes: [{ text: 'Note.' }, { text: 'Two.' }] },
  ]);
});

test('a table cell keeps each \\ before a |: code toDocBook writes as grep a\\|b reads back with its \\, text as written', () => {
  const t = (value) => ({ type: 'text', value });
  const code = (value) => ({ type: 'code', value });
  const doc = {
    blocks: [
      {
        type: 'table',
        head: [[t('Pattern')], [t('Means')]],
        rows: [
          [[code('grep a\\|b')], [t('a or b')]],
          [[code('a\\\\|b')], [t('x | y')]],
          [[code('p|q')], [t('a\\|b and c\\ | d')]],
        ],
      },
    ],
  };
  const xml = toDocBook(doc);
  assert.match(xml, /<literal>grep a\\\|b<\/literal>/);
  const back = fromDocBook(xml).doc;
  assert.deepEqual(back.blocks, doc.blocks);
  assert.ok(validate(back).ok, JSON.stringify(validate(back)));
});

test('an <itemizedlist role="checklist">, which toDocBook writes for a checklist, reads back as that checklist, ticks and nesting kept', () => {
  const t = (value) => ({ type: 'text', value });
  const doc = {
    blocks: [
      {
        type: 'list',
        ordered: false,
        task: true,
        items: [
          { content: [t('Water the beds')], checked: true },
          { content: [t('[x] is written, not ticked')], checked: false, children: [{ type: 'list', ordered: false, items: [[t('rake')]] }] },
          { content: [{ type: 'strong', children: [t('Seed')] }, t(' the rows')], checked: true },
        ],
      },
    ],
  };
  const xml = toDocBook(doc);
  assert.match(xml, /<itemizedlist role="checklist"><listitem role="checked">/);
  const back = fromDocBook(xml).doc;
  assert.deepEqual(back.blocks, doc.blocks);
  assert.ok(validate(back).ok, JSON.stringify(validate(back)));

  // Any role but checked is a [ ]; a list with no checklist role, or an orderedlist, stays a plain list.
  const read = (xml) => fromDocBook(`<article>${xml}</article>`).doc.blocks;
  assert.deepEqual(read('<itemizedlist role="Checklist"><listitem role="CHECKED"><para>a</para></listitem><listitem><para>b</para></listitem></itemizedlist>'), [
    { type: 'list', ordered: false, task: true, items: [{ content: [t('a')], checked: true }, { content: [t('b')], checked: false }] },
  ]);
  assert.deepEqual(read('<itemizedlist><listitem role="checked"><para>a</para></listitem></itemizedlist>'), [{ type: 'list', ordered: false, items: [[t('a')]] }]);
  assert.deepEqual(read('<orderedlist role="checklist"><listitem role="checked"><para>a</para></listitem></orderedlist>'), [{ type: 'list', ordered: true, items: [[t('a')]] }]);
  // An item that opens with no paragraph keeps its words and its box, never a stray [x] in its words.
  assert.deepEqual(read('<itemizedlist role="checklist"><listitem role="checked"><programlisting>x</programlisting></listitem><listitem role="checked"><para>b</para></listitem></itemizedlist>'), [
    { type: 'list', ordered: false, task: true, items: [{ content: [{ type: 'code', value: 'x' }], checked: true }, { content: [t('b')], checked: true }] },
  ]);
});

test('an empty checklist item, which toDocBook writes as <para/>, reads back with its box, a list under it kept', () => {
  const t = (value) => ({ type: 'text', value });
  const read = (xml) => fromDocBook(`<article>${xml}</article>`).doc;
  const empty = read('<itemizedlist role="checklist"><listitem role="checked"><para/></listitem><listitem role="unchecked"><para></para></listitem><listitem role="unchecked"><para>b</para></listitem></itemizedlist>');
  assert.deepEqual(empty.blocks, [
    { type: 'list', ordered: false, task: true, items: [{ content: [], checked: true }, { content: [], checked: false }, { content: [t('b')], checked: false }] },
  ]);
  assert.ok(validate(empty).ok, JSON.stringify(validate(empty)));
  const nested = read('<itemizedlist role="checklist"><listitem role="checked"><para/><itemizedlist><listitem><para>c</para></listitem></itemizedlist></listitem><listitem role="unchecked"><para>b</para></listitem></itemizedlist>');
  assert.deepEqual(nested.blocks, [
    {
      type: 'list',
      ordered: false,
      task: true,
      items: [
        { content: [], checked: true, children: [{ type: 'list', ordered: false, items: [[t('c')]] }] },
        { content: [t('b')], checked: false },
      ],
    },
  ]);
  assert.ok(validate(nested).ok, JSON.stringify(validate(nested)));

  // The same through toDocBook: empty items, ticked or not, one holding a checklist of its own.
  const doc = {
    blocks: [
      {
        type: 'list',
        ordered: false,
        task: true,
        items: [
          { content: [], checked: true },
          { content: [], checked: false, children: [{ type: 'list', ordered: false, task: true, items: [{ content: [], checked: true }, { content: [t('d')], checked: false }] }] },
          { content: [t('e')], checked: true },
        ],
      },
    ],
  };
  const back = fromDocBook(toDocBook(doc)).doc;
  assert.deepEqual(back.blocks, doc.blocks);
  assert.ok(validate(back).ok, JSON.stringify(validate(back)));

  // A file that holds U+FFFF, as written or as a reference, keeps it as text; there an empty item is dropped, as before.
  for (const ffff of ['\uffff', '&#xFFFF;', '&#65535;']) {
    assert.deepEqual(read(`<itemizedlist role="checklist"><listitem role="checked"><para/></listitem><listitem role="checked"><para>${ffff}b</para></listitem></itemizedlist>`).blocks, [
      { type: 'list', ordered: false, task: true, items: [{ content: [t('\uffffb')], checked: true }] },
    ]);
  }
});

test('a checklist of 50,000 items, words or empty, is read in linear time', () => {
  for (const words of ['a', '']) {
    const items = `<listitem role="checked"><para>${words}</para></listitem>`.repeat(50_000);
    const { doc } = underBudget(3000, () => fromDocBook(`<article><itemizedlist role="checklist">${items}</itemizedlist></article>`));
    assert.ok(validate(doc).ok);
    assert.equal(doc.blocks[0].task, true);
    assert.equal(doc.blocks[0].items.length, 50_000);
    assert.ok(doc.blocks[0].items.every((i) => i.checked === true && i.content.length === (words ? 1 : 0)));
  }
});

test('marked runs side by side, as toDocBook writes two runs of one mark, read back as their words, no * or ` added', () => {
  const t = (value, marks) => ({ type: 'text', value, marks });
  const words = (value) => [{ type: 'text', value }];
  const as = { italic: { type: 'em', children: words('abcd') }, bold: { type: 'strong', children: words('abcd') }, code: { type: 'code', value: 'abcd' } };
  for (const mark of ['italic', 'bold', 'code']) {
    const blocks = [{ type: 'paragraph', content: [t('ab', [mark]), t('cd', [mark]), t(' end', [])] }];
    const { doc } = fromDocBook(toDocBook({ title: 'Runs', blocks }));
    assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [as[mark], { type: 'text', value: ' end' }] }]);
  }
  const { doc } = fromDocBook('<article><section><title><literal>q</literal><code>r</code></title><para><emphasis role="bold">x</emphasis><emphasis role="strong">y</emphasis><emphasis>z</emphasis><literal>q</literal><code>r</code></para></section></article>');
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 2, content: [{ type: 'code', value: 'qr' }] },
    { type: 'paragraph', content: [{ type: 'strong', children: words('xy') }, { type: 'em', children: words('z') }, { type: 'code', value: 'qr' }] },
  ]);
});

test('50,000 marked runs side by side are read in linear time, as one run', () => {
  const { doc } = underBudget(3000, () => fromDocBook(`<article><para>${'<emphasis>a</emphasis>'.repeat(50_000)}</para></article>`));
  assert.ok(validate(doc).ok);
  const [run, ...more] = doc.blocks[0].content;
  assert.equal(more.length, 0);
  assert.equal(run.type, 'em');
  assert.equal(run.children.length, 1);
  assert.ok(run.children[0].value === 'a'.repeat(50_000), 'one run of 50,000 a, no * among them');
});

test('marked runs side by side that hold code side by side read back as one code run, no ` added', () => {
  const read = (para) => fromDocBook(`<article><para>${para}</para></article>`).doc.blocks;
  const code = (value) => ({ type: 'code', value });
  assert.deepEqual(read('<emphasis><literal>a</literal></emphasis><emphasis><literal>b</literal></emphasis>'), [{ type: 'paragraph', content: [{ type: 'em', children: [code('ab')] }] }]);
  assert.deepEqual(read('<emphasis role="bold"><emphasis><code>a</code></emphasis></emphasis><emphasis role="bold"><emphasis><code>b</code></emphasis></emphasis>'), [
    { type: 'paragraph', content: [{ type: 'em', children: [{ type: 'strong', children: [code('ab')] }] }] },
  ]);
  const t = (value) => ({ type: 'text', value, marks: ['italic', 'code'] });
  const { doc } = fromDocBook(toDocBook({ title: 'Runs', blocks: [{ type: 'paragraph', content: [t('a'), t('b')] }] }));
  assert.equal(JSON.stringify(doc.blocks).includes('`'), false);
});

test('a strike mark, which toDocBook writes as <emphasis role="strikethrough">, reads back struck through, not as italic', () => {
  const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
  const words = (value) => [{ type: 'text', value }];
  const blocks = [{ type: 'paragraph', content: [t('Old '), t('price', ['strike']), t(', '), t('new', ['italic']), t(' and '), t('gone', ['strike', 'bold']), t('.')] }];
  const { doc, notices } = fromDocBook(toDocBook({ title: 'Prices', blocks }));
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks, [
    {
      type: 'paragraph',
      content: [
        { type: 'text', value: 'Old ' },
        { type: 'strikethrough', children: words('price') },
        { type: 'text', value: ', ' },
        { type: 'em', children: words('new') },
        { type: 'text', value: ' and ' },
        { type: 'strikethrough', children: [{ type: 'strong', children: words('gone') }] },
        { type: 'text', value: '.' },
      ],
    },
  ]);
});

test('a struck-through run beside an italic run stays its own run: two marks, never one italic of both words', () => {
  const read = (para) => fromDocBook(`<article><para>${para}</para></article>`).doc.blocks;
  const words = (value) => [{ type: 'text', value }];
  assert.deepEqual(read('<emphasis role="strikethrough">s</emphasis><emphasis>i</emphasis>'), [
    { type: 'paragraph', content: [{ type: 'strikethrough', children: words('s') }, { type: 'em', children: words('i') }] },
  ]);
  assert.deepEqual(read('<emphasis>i</emphasis><emphasis role="strikethrough">s</emphasis>'), [
    { type: 'paragraph', content: [{ type: 'em', children: words('i') }, { type: 'strikethrough', children: words('s') }] },
  ]);
  // Struck runs side by side are one run, as italic and bold ones are; role="strike" and "line-through", as other DocBook tools write it, read the same.
  for (const role of ['strikethrough', 'Strike', 'line-through']) {
    assert.deepEqual(read(`<emphasis role="${role}">ab</emphasis><emphasis role="strikethrough">cd</emphasis> end`), [
      { type: 'paragraph', content: [{ type: 'strikethrough', children: words('abcd') }, { type: 'text', value: ' end' }] },
    ]);
  }
  // A ~ of the file's own words is a word, never a marker.
  assert.deepEqual(read('a~~b~~c <emphasis role="strikethrough">x~~y</emphasis>'), [
    { type: 'paragraph', content: [{ type: 'text', value: 'a~~b~~c ' }, { type: 'strikethrough', children: words('x~~y') }] },
  ]);
});

test('50,000 struck-through runs side by side are read in linear time, as one run', () => {
  const { doc } = underBudget(3000, () => fromDocBook(`<article><para>${'<emphasis role="strikethrough">a</emphasis>'.repeat(50_000)}</para></article>`));
  assert.ok(validate(doc).ok);
  const [run, ...more] = doc.blocks[0].content;
  assert.equal(more.length, 0);
  assert.equal(run.type, 'strikethrough');
  assert.ok(run.children.length === 1 && run.children[0].value === 'a'.repeat(50_000), 'one run of 50,000 a, no ~ among them');
});
