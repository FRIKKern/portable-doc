// SPDX-License-Identifier: Apache-2.0
// readHtml and fromHtml keep a link's title attribute on the link node (in prose and table cells):
// white space collapsed and trimmed, capped at 300 UTF-16 units without splitting a surrogate pair
// or leaving a trailing space, omitted when blank or when the link's address is refused, and kept
// through HTML export and reimport.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderPortableDocument } from '@portable-doc/react';
import { validate } from '@portable-doc/validate';
import { fromHtml, readHtml } from './index.js';

const t = (value) => ({ type: 'text', value });
const read = (html) => {
  const out = readHtml(html);
  assert.deepEqual(validate({ blocks: out.blocks }), { ok: true }, html);
  return out.blocks;
};

test('a link title attribute is kept on the link node and validates cleanly', () => {
  const html = '<p>Read <a href="https://example.com/guide" title="The full setup guide">the guide</a>.</p>';
  const blocks = read(html);
  assert.deepEqual(blocks, [
    {
      type: 'paragraph',
      content: [
        t('Read '),
        { type: 'link', href: 'https://example.com/guide', title: 'The full setup guide', children: [t('the guide')] },
        t('.'),
      ],
    },
  ]);
  assert.deepEqual(fromHtml(html), blocks);
});

test('newlines, tabs and repeated spaces in a link title collapse to single spaces and trim', () => {
  const html = '<p><a href="https://example.com/guide" title="  The\n\tfull   setup\r\n  guide &amp; notes  ">guide</a></p>';
  assert.deepEqual(read(html), [
    {
      type: 'paragraph',
      content: [{ type: 'link', href: 'https://example.com/guide', title: 'The full setup guide & notes', children: [t('guide')] }],
    },
  ]);
});

test('a link title longer than 300 characters caps cleanly without splitting surrogate pairs or leaving a trailing space', () => {
  const ascii = read(`<p><a href="https://example.com/guide" title="${'a'.repeat(350)}">guide</a></p>`)[0].content[0];
  assert.equal(ascii.title, 'a'.repeat(300));
  assert.equal(ascii.title.length, 300);

  const emojiSplit = read(`<p><a href="https://example.com/guide" title="${'x'.repeat(299)}😀 more">guide</a></p>`)[0].content[0];
  assert.equal(emojiSplit.title, 'x'.repeat(299));
  assert.equal(emojiSplit.title.isWellFormed(), true);
  assert.equal(Buffer.from(emojiSplit.title, 'utf8').toString('utf8'), emojiSplit.title);

  const emojiFit = read(`<p><a href="https://example.com/guide" title="${'x'.repeat(298)}😀 more">guide</a></p>`)[0].content[0];
  assert.equal(emojiFit.title, `${'x'.repeat(298)}😀`);
  assert.equal(emojiFit.title.isWellFormed(), true);

  const trailingSpace = read(`<p><a href="https://example.com/guide" title="${'x'.repeat(299)} more">guide</a></p>`)[0].content[0];
  assert.equal(trailingSpace.title, 'x'.repeat(299));
  assert.equal(trailingSpace.title.endsWith(' '), false);

  const spaceBeforeEmoji = read(`<p><a href="https://example.com/guide" title="${'x'.repeat(298)} 😀 more">guide</a></p>`)[0].content[0];
  assert.equal(spaceBeforeEmoji.title, 'x'.repeat(298));
  assert.equal(spaceBeforeEmoji.title.endsWith(' '), false);
});

test('an empty or whitespace-only title omits the title key', () => {
  for (const attr of ['title=""', 'title="   \n\t  "', 'title="&nbsp;  "', 'title']) {
    const blocks = read(`<p><a href="https://example.com/guide" ${attr}>guide</a></p>`);
    const link = blocks[0].content[0];
    assert.deepEqual(link, { type: 'link', href: 'https://example.com/guide', children: [t('guide')] });
    assert.equal(Object.hasOwn(link, 'title'), false, attr);
  }
});

test('a link without a title attribute is unchanged', () => {
  const blocks = read('<p><a href="https://example.com/guide">guide</a></p>');
  const link = blocks[0].content[0];
  assert.deepEqual(link, { type: 'link', href: 'https://example.com/guide', children: [t('guide')] });
  assert.equal(Object.hasOwn(link, 'title'), false);
});

test('an unsafe href drops the link without emitting title or href', () => {
  const blocks = read('<p>Click <a href="javascript:alert(1)" title="Ignored tooltip">here</a>.</p>');
  assert.deepEqual(blocks, [{ type: 'paragraph', content: [t('Click here.')] }]);
  assert.equal(JSON.stringify(blocks).includes('Ignored tooltip'), false);
  assert.equal(JSON.stringify(blocks).includes('javascript:'), false);
});

test('links inside HTML table cells keep normalized titles and drop unsafe or blank ones', () => {
  const html = `<table>
    <tr><th><a href="/head" title="  Header\n  link  ">Head</a></th><th>Notes</th></tr>
    <tr>
      <td><a href="/guide" title="Setup guide &amp; tips">Guide</a></td>
      <td><a href="/emoji" title="${'x'.repeat(299)}😀 more">Emoji</a> <a href="/blank" title="   ">Blank</a> <a href="javascript:alert(1)" title="Bad">Skip</a></td>
    </tr>
  </table>`;
  const blocks = read(html);
  assert.deepEqual(blocks, [
    {
      type: 'table',
      head: [
        [{ type: 'link', href: '/head', title: 'Header link', children: [t('Head')] }],
        [t('Notes')],
      ],
      rows: [[
        [{ type: 'link', href: '/guide', title: 'Setup guide & tips', children: [t('Guide')] }],
        [
          { type: 'link', href: '/emoji', title: 'x'.repeat(299), children: [t('Emoji')] },
          t(' '),
          { type: 'link', href: '/blank', children: [t('Blank')] },
          t(' Skip'),
        ],
      ]],
    },
  ]);
});

test('link titles survive HTML export and reimport with special characters escaped', () => {
  const html = '<p>Read <a href="https://example.com/guide" title="The &quot;full&quot; &lt;guide&gt; &amp; &#39;notes&#39;">the guide</a>.</p>';
  const blocks = read(html);
  const exported = renderPortableDocument(blocks);
  assert.equal(exported, html);
  assert.deepEqual(read(exported), blocks);
});

test('nested links in HTML prose and table cells keep only the outer link and drop the inner href and title', () => {
  const prose = read('<p><a href="/outer" title="Outer"><a href="/inner" title="Inner">word</a></a></p>');
  assert.deepEqual(prose, [{ type: 'paragraph', content: [{ type: 'link', href: '/outer', title: 'Outer', children: [t('word')] }] }]);
  assert.equal(JSON.stringify(prose).includes('/inner'), false);
  assert.equal(JSON.stringify(prose).includes('Inner'), false);

  const table = read('<table><tr><td><a href="/outer" title="Outer"><a href="/inner" title="Inner">word</a></a></td><td><a href="/outer" title="Outer"><b><a href="/inner" title="Inner">bold</a></b></a></td></tr></table>');
  assert.deepEqual(table, [
    {
      type: 'table',
      rows: [[
        [{ type: 'link', href: '/outer', title: 'Outer', children: [t('word')] }],
        [{ type: 'link', href: '/outer', title: 'Outer', children: [{ type: 'strong', children: [t('bold')] }] }],
      ]],
    },
  ]);
  assert.equal(JSON.stringify(table).includes('/inner'), false);
  assert.equal(JSON.stringify(table).includes('Inner'), false);

  // An unsafe outer href drops the outer link, so a safe inner link still survives.
  const unsafeOuter = read('<table><tr><td><a href="javascript:alert(1)" title="Bad"><a href="/inner" title="Good">word</a></a></td></tr></table>');
  assert.deepEqual(unsafeOuter, [
    { type: 'table', rows: [[[{ type: 'link', href: '/inner', title: 'Good', children: [t('word')] }]]] },
  ]);

  // HTML export and reimport keep the single outer link and its title in both prose and table cells.
  const exportedProse = renderPortableDocument(prose);
  assert.equal(exportedProse, '<p><a href="/outer" title="Outer">word</a></p>');
  assert.deepEqual(read(exportedProse), prose);

  const plainTable = read('<table><tr><td><a href="/outer" title="Outer"><a href="/inner" title="Inner">word</a></a></td></tr></table>');
  const exportedTable = renderPortableDocument(plainTable);
  assert.equal(exportedTable.includes('title="Inner"'), false);
  assert.equal(exportedTable.includes('href="/inner"'), false);
  assert.equal(exportedTable.includes('href="/outer" title="Outer"'), true);
  assert.deepEqual(read(exportedTable), plainTable);
});

test('a deeply nested empty inner link past the depth limit does not leak its href into the outer link label', () => {
  const input = `<a href="/outer" title="Outer">before ${'<b>'.repeat(500)}<a href="/inner" title="Inner"></a>${'</b>'.repeat(500)} after</a>`;
  const table = read(`<table><tr><td>${input}</td></tr></table>`);
  assert.deepEqual(table, [
    {
      type: 'table',
      rows: [[[{ type: 'link', href: '/outer', title: 'Outer', children: [t('before  after')] }]]],
    },
  ]);
  assert.equal(JSON.stringify(table).includes('/inner'), false);
  assert.equal(JSON.stringify(table).includes('Inner'), false);
});

test('image title attributes remain ignored on standalone and inline images', () => {
  assert.deepEqual(read('<img src="https://example.com/a.png" alt="Chart" title="Tooltip">'), [
    { type: 'image', src: 'https://example.com/a.png', alt: 'Chart' },
  ]);
  assert.deepEqual(read('<p>See <img src="https://example.com/a.png" alt="Chart" title="Tooltip">.</p>'), [
    { type: 'paragraph', content: [t('See '), { type: 'link', href: 'https://example.com/a.png', children: [t('Chart')] }, t('.')] },
  ]);
});
