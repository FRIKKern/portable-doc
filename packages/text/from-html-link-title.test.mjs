// SPDX-License-Identifier: Apache-2.0
// readHtml and fromHtml keep a link's title attribute on the link node: white space collapsed and
// trimmed, capped at 300 characters, omitted when blank or when the link's address is refused.
import assert from 'node:assert/strict';
import { test } from 'node:test';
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

test('a link title longer than 300 characters caps cleanly at 300 characters', () => {
  const long = 'a'.repeat(350);
  const blocks = read(`<p><a href="https://example.com/guide" title="${long}">guide</a></p>`);
  const link = blocks[0].content[0];
  assert.equal(link.type, 'link');
  assert.equal(link.title.length, 300);
  assert.equal(link.title, 'a'.repeat(300));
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

test('image title attributes remain ignored on standalone and inline images', () => {
  assert.deepEqual(read('<img src="https://example.com/a.png" alt="Chart" title="Tooltip">'), [
    { type: 'image', src: 'https://example.com/a.png', alt: 'Chart' },
  ]);
  assert.deepEqual(read('<p>See <img src="https://example.com/a.png" alt="Chart" title="Tooltip">.</p>'), [
    { type: 'paragraph', content: [t('See '), { type: 'link', href: 'https://example.com/a.png', children: [t('Chart')] }, t('.')] },
  ]);
});
