// SPDX-License-Identifier: Apache-2.0
// readHtml reads a page's tables, <details> and rendered alert boxes (GitHub, Docusaurus, MkDocs) as
// table, expandable and callout blocks, by the Markdown import's rules, and the blocks pass validate.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { HTML_TABLE_KEPT_AS_TEXT, HTML_TABLE_SPANS_SPREAD, readHtml } from './index.js';

const t = (value) => ({ type: 'text', value });
const read = (html) => {
  const out = readHtml(html);
  assert.deepEqual(validate({ blocks: out.blocks }), { ok: true }, html);
  return out;
};

// A README as GitHub renders it, trimmed: a table in its wrapper element and a NOTE alert.
const GITHUB = `<article class="markdown-body entry-content container-lg" itemprop="text">
<p dir="auto">Flags the tool takes:</p>
<markdown-accessiblity-table><table>
<thead>
<tr>
<th>Flag</th>
<th align="right">Default</th>
</tr>
</thead>
<tbody>
<tr>
<td><code>--depth</code></td>
<td align="right">3</td>
</tr>
<tr>
<td>See <a href="https://example.com/docs" rel="nofollow">the docs</a></td>
<td align="right"><strong>none</strong></td>
</tr>
</tbody>
</table></markdown-accessiblity-table>
<div class="markdown-alert markdown-alert-note" dir="auto"><p class="markdown-alert-title" dir="auto"><svg class="octicon octicon-info mr-2" viewBox="0 0 16 16" version="1.1" width="16" height="16" aria-hidden="true"><path d="M0 8a8 8 0 1 1 16 0Z"></path></svg>Note</p><p dir="auto">Depth counts from the <em>top</em>.</p>
</div>
</article>`;

test('a GitHub README page reads its table as a table block and its NOTE alert as an info callout', () => {
  const { blocks, notices } = read(GITHUB);
  assert.deepEqual(blocks, [
    { type: 'paragraph', content: [t('Flags the tool takes:')] },
    {
      type: 'table',
      head: [[t('Flag')], { content: [t('Default')], align: 'right' }],
      rows: [
        [[{ type: 'code', value: '--depth' }], { content: [t('3')], align: 'right' }],
        [
          [t('See '), { type: 'link', href: 'https://example.com/docs', children: [t('the docs')] }],
          { content: [{ type: 'strong', children: [t('none')] }], align: 'right' },
        ],
      ],
    },
    // The title paragraph only names the type, so no title, as `> [!NOTE]` has none.
    { type: 'callout', tone: 'info', content: [t('Depth counts from the '), { type: 'em', children: [t('top')] }, t('.')] },
  ]);
  assert.deepEqual(notices, []);
});

// A Docusaurus page: a warning admonition with its own title, and a details block.
const DOCUSAURUS = `<div class="theme-admonition theme-admonition-warning admonition_xJq3 alert alert--warning"><div class="admonitionHeading_Gvgb"><span class="admonitionIcon_Rf37"><svg viewBox="0 0 16 16"><path fill-rule="evenodd" d="M8.9 1.5"></path></svg></span>Mind the cache</div><div class="admonitionContent_BuS1"><p>Clear it after an <code>upgrade</code>.</p><ul><li>Stop the server</li></ul></div></div>
<details class="details_lb9f alert alert--info details_b_Ee" data-collapsed="true"><summary>Why a cache?</summary><div><div class="collapsibleContent_i85q"><p>Reads are <strong>slow</strong>.</p></div></div></details>`;

test('a Docusaurus warning admonition reads as a titled warning callout and its details as an expandable', () => {
  const { blocks, notices } = read(DOCUSAURUS);
  assert.deepEqual(blocks, [
    {
      type: 'callout',
      tone: 'warning',
      title: 'Mind the cache',
      content: [t('Clear it after an '), { type: 'code', value: 'upgrade' }, t('.')],
      slots: { body: [{ type: 'list', ordered: false, items: [[t('Stop the server')]] }] },
    },
    {
      type: 'expandable',
      summary: 'Why a cache?',
      blocks: [{ type: 'paragraph', content: [t('Reads are '), { type: 'strong', children: [t('slow')] }, t('.')] }],
    },
  ]);
  assert.deepEqual(notices, []);
});

// An MkDocs Material page: a tip with its own title, and a note whose title is its type.
const MKDOCS = `<div class="admonition tip">
<p class="admonition-title">Use the cache</p>
<p>It saves a <em>minute</em>.</p>
</div>
<div class="admonition note">
<p class="admonition-title">Note</p>
<p>Plain words.</p>
</div>`;

test('MkDocs admonitions read as callouts with their tones, and a title only when it is more than the type', () => {
  assert.deepEqual(read(MKDOCS).blocks, [
    { type: 'callout', tone: 'success', title: 'Use the cache', content: [t('It saves a '), { type: 'em', children: [t('minute')] }, t('.')] },
    { type: 'callout', tone: 'info', content: [t('Plain words.')] },
  ]);
});

test('an open details holds a table, whose spread span is noticed at its path', () => {
  const html = '<details open><summary>More</summary><table><tr><th>A</th><th>B</th></tr><tr><td colspan="2">wide</td></tr></table></details>';
  const { blocks, notices } = read(html);
  assert.deepEqual(blocks, [
    { type: 'expandable', summary: 'More', open: true, blocks: [{ type: 'table', head: [[t('A')], [t('B')]], rows: [[[t('wide')], []]] }] },
  ]);
  assert.deepEqual(notices, [{ code: HTML_TABLE_SPANS_SPREAD, path: '/blocks/0/blocks/0', line: 1, lines: 1 }]);
});

test('a table holding a list keeps its words as before, with the notice naming why', () => {
  const html = '<p>Before</p>\n<table>\n<tr><td>Steps</td><td><ul><li>one</li><li>two</li></ul></td></tr>\n</table>\n';
  const { blocks, notices } = read(html);
  assert.deepEqual(blocks, [
    { type: 'paragraph', content: [t('Before')] },
    { type: 'paragraph', content: [t('Steps')] },
    { type: 'list', ordered: false, items: [[t('one')], [t('two')]] },
  ]);
  assert.deepEqual(notices, [{ code: HTML_TABLE_KEPT_AS_TEXT, path: '/blocks/1', line: 2, lines: 3, why: 'list' }]);
});
