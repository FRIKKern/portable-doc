// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDocBook } from './index.js';

const t = (value) => ({ type: 'text', value });
const ARTICLE = `<?xml version="1.0"?>
<article xmlns="http://docbook.org/ns/docbook" xmlns:xlink="http://www.w3.org/1999/xlink" version="5.0">
  <info><title>Install guide</title><author><personname><firstname>Ada</firstname><surname>Byron</surname></personname></author><pubdate>2026-12-01</pubdate></info>
  <section xml:id="setup"><title>Set up</title>
    <para>Read <emphasis role="strong">this</emphasis>, run <literal>make</literal>, see <link linkend="run">Running</link> or <link xlink:href="https://example.com">the site</link>.<footnote><para>A note.</para></footnote></para>
    <orderedlist startingnumber="3"><listitem><para>One</para></listitem><listitem><para>Two</para><itemizedlist><listitem><para>a</para></listitem></itemizedlist></listitem></orderedlist>
    <section xml:id="run"><title>Running</title>
      <informaltable><tgroup cols="2"><thead><row><entry>Key</entry><entry>Value</entry></row></thead><tbody><row><entry>a</entry><entry><para>1</para></entry></row></tbody></tgroup></informaltable>
      <programlisting language="Bash">
make install
  echo done
</programlisting>
      <warning><title>Back up</title><para>Data goes.</para></warning>
      <figure xml:id="chart"><title>The chart</title><mediaobject><imageobject><imagedata fileref="img/chart.png"/></imageobject><textobject><phrase>A chart</phrase></textobject></mediaobject></figure>
      <variablelist><varlistentry><term>T</term><listitem><para>D</para></listitem></varlistentry></variablelist>
    </section>
  </section>
</article>`;

test('an article reads as a valid doc: title and meta, sections with ids, marks and links, lists, a table, code, a callout, a figure and a footnote', () => {
  const { doc, notices } = fromDocBook(ARTICLE);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.equal(doc.title, 'Install guide');
  assert.deepEqual(doc.meta, { author: 'Ada Byron', date: '2026-12-01' });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: [t('Set up')], id: 'setup' },
    { type: 'paragraph', content: [t('Read '), { type: 'strong', children: [t('this')] }, t(', run '), { type: 'code', value: 'make' }, t(', see '), { type: 'link', href: '#run', children: [t('Running')] }, t(' or '), { type: 'link', href: 'https://example.com', children: [t('the site')] }, t('.[1]')] },
    { type: 'list', ordered: true, start: 3, items: [[t('One')], { content: [t('Two')], children: [{ type: 'list', ordered: false, items: [[t('a')]] }] }] },
    { type: 'heading', level: 2, content: [t('Running')], id: 'run' },
    { type: 'table', head: [[t('Key')], [t('Value')]], rows: [[[t('a')], [t('1')]]] },
    { type: 'code', value: 'make install\n  echo done', lang: 'bash' },
    { type: 'callout', tone: 'warning', title: 'Back up', content: [t('Data goes.')] },
    { type: 'figure', child: { type: 'image', src: 'img/chart.png', alt: 'A chart' }, caption: 'The chart', id: 'chart' },
    { type: 'paragraph', content: [t('T D')] },
    { type: 'footnote', notes: [{ text: 'A note.' }] },
  ]);
  // One notice per unknown element name, at the block its words went to.
  assert.deepEqual(notices.map((n) => [n.code, n.path, n.line]), [['docbook_element_kept_as_text', '/blocks/8', 15], ['docbook_element_kept_as_text', '/blocks/8', 15]]);
});

test('a chapter root is a heading; a root that is not DocBook is refused', () => {
  assert.deepEqual(fromDocBook('<chapter xml:id="c"><title>C</title><para>p</para></chapter>').doc.blocks, [{ type: 'heading', level: 1, content: [t('C')], id: 'c' }, { type: 'paragraph', content: [t('p')] }]);
  assert.deepEqual(fromDocBook('<html><p>hi</p></html>'), { doc: null, notices: [], failure: { kind: 'docbook', message: 'not a DocBook file: its root element is <html>, not article, book, chapter or section' } });
});

test('a DOCTYPE is skipped whole: an external entity is never resolved, a declared one never expanded', () => {
  const xml = '<?xml version="1.0"?>\n<!DOCTYPE article [\n<!ENTITY xxe SYSTEM "file:///etc/passwd">\n<!ENTITY a "x>y">\n]>\n<article><para>Hi &xxe; &a; &amp; &#65;</para></article>';
  assert.deepEqual(fromDocBook(xml).doc.blocks, [{ type: 'paragraph', content: [t('Hi &xxe; &a; & A')] }]);
});

test('hostile DocBook is cut by the work meter: billion laughs, 10,000 deep and a huge text node each finish under 1 s', () => {
  const laughs = Array.from({ length: 9 }, (_, k) => `<!ENTITY lol${k + 1} "${`&lol${k || ''};`.repeat(10)}">`).join('');
  const lol = underBudget(1000, () => fromDocBook(`<!DOCTYPE article [<!ENTITY lol "lol">${laughs}]><article><para>&lol9;</para></article>`));
  assert.deepEqual(lol.doc.blocks, [{ type: 'paragraph', content: [t('&lol9;')] }]);

  const deep = underBudget(1000, () => fromDocBook(`<article>${'<section><title>x</title>'.repeat(10_000)}${'</section>'.repeat(10_000)}</article>`));
  assert.ok(validate(deep.doc).ok);
  assert.deepEqual(deep.notices.map((n) => n.code), ['docbook_nesting_kept_as_text']);

  // 5 MB of text four elements deep passes the 16 M budget: the rest is one paragraph, every word kept.
  const huge = underBudget(1000, () => fromDocBook(`<article><section><section><para>${'word '.repeat(1_000_000)}</para></section></section></article>`));
  assert.ok(validate(huge.doc).ok);
  assert.deepEqual(huge.notices.map((n) => n.code), ['import_work_spent']);
  assert.equal(huge.doc.blocks[0].content[0].value.split(' ').length, 1_000_000);
});
