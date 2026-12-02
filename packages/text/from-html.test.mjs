// SPDX-License-Identifier: Apache-2.0
// fromHtml and readHtml: an HTML page as blocks that pass validate, with no DOM.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromHtml, readHtml } from './index.js';

const t = (value) => ({ type: 'text', value });
const valid = (blocks) => {
  const r = validate({ blocks });
  assert.ok(r.ok, JSON.stringify(r.errors, null, 1));
};

const PAGE = `<!DOCTYPE html>
<html><head><title>Field notes</title><style>p { color: red }</style><script>alert(1)</script></head>
<body>
<h1>Field notes</h1>
<p>Plain <b>bold</b>, <strong>strong</strong>, <i>it</i>, <em>em</em>, <s>gone</s>, <del>cut</del>, <code>x = 1</code> and <a href="https://example.com/a">a link</a>.<br>Next line.</p>
<!-- a comment -->
<h3>Lists</h3>
<ul>
  <li>one
    <ul><li>nested</li></ul>
  </li>
  <li>two</li>
</ul>
<ol start="3"><li>third</li><li>fourth</li></ol>
<ul><li><input type="checkbox" checked> done</li><li><input type="checkbox"> todo</li></ul>
<blockquote><p>Said <em>once</em>.</p></blockquote>
<pre><code class="language-js">const a = 1;
if (a &lt; 2) {}
</code></pre>
<hr>
<img src="https://example.com/a.png" alt="A chart" width="640">
<figure><img src="https://example.com/b.png" alt="B"><figcaption>The <b>second</b> chart</figcaption></figure>
<div>Inside a <span>span</span> &amp; a div</div>
</body></html>
`;

const EXPECTED = [
  { type: 'heading', level: 1, content: [t('Field notes')] },
  {
    type: 'paragraph',
    content: [
      t('Plain '), { type: 'strong', children: [t('bold')] }, t(', '), { type: 'strong', children: [t('strong')] }, t(', '),
      { type: 'em', children: [t('it')] }, t(', '), { type: 'em', children: [t('em')] }, t(', '),
      { type: 'strikethrough', children: [t('gone')] }, t(', '), { type: 'strikethrough', children: [t('cut')] }, t(', '),
      { type: 'code', value: 'x = 1' }, t(' and '), { type: 'link', href: 'https://example.com/a', children: [t('a link')] },
      t('.\nNext line.'),
    ],
  },
  { type: 'heading', level: 3, content: [t('Lists')] },
  { type: 'list', ordered: false, items: [{ content: [t('one')], children: [{ type: 'list', ordered: false, items: [[t('nested')]] }] }, [t('two')]] },
  { type: 'list', ordered: true, items: [[t('third')], [t('fourth')]], start: 3 },
  { type: 'list', ordered: false, task: true, items: [{ content: [t('done')], checked: true }, { content: [t('todo')], checked: false }] },
  { type: 'blockquote', content: [t('Said '), { type: 'em', children: [t('once')] }, t('.')] },
  { type: 'code', value: 'const a = 1;\nif (a < 2) {}', lang: 'js' },
  { type: 'divider' },
  { type: 'image', src: 'https://example.com/a.png', alt: 'A chart', width: 640 },
  { type: 'figure', child: { type: 'image', src: 'https://example.com/b.png', alt: 'B' }, caption: 'The second chart' },
  { type: 'paragraph', content: [t('Inside a span & a div')] },
];

test('a page with every tag fromHtml reads gives the expected blocks, and they pass validate', () => {
  const blocks = fromHtml(PAGE);
  assert.deepEqual(blocks, EXPECTED);
  valid(blocks);
});

test('readHtml gives the page title and no notices for an ordinary page', () => {
  assert.deepEqual(readHtml(PAGE), { blocks: EXPECTED, notices: [], title: 'Field notes' });
  assert.equal('title' in readHtml('<p>x</p>'), false);
});

test('tags left open close as a browser closes them', () => {
  assert.deepEqual(fromHtml('<p>one<p>two<ul><li>a<li>b</ul>'), [
    { type: 'paragraph', content: [t('one')] },
    { type: 'paragraph', content: [t('two')] },
    { type: 'list', ordered: false, items: [[t('a')], [t('b')]] },
  ]);
});

test('an unsafe address is no link, a "<" that opens no tag is text, and white space runs together', () => {
  assert.deepEqual(fromHtml('<p><a href="javascript:alert(1)">click</a>   <a href="/docs">docs</a></p>'), [
    { type: 'paragraph', content: [t('click '), { type: 'link', href: '/docs', children: [t('docs')] }] },
  ]);
  assert.deepEqual(fromHtml('<p>\n  1 &lt; 2 and 3 < 4\n</p>'), [{ type: 'paragraph', content: [t('1 < 2 and 3 < 4')] }]);
  assert.deepEqual(fromHtml('<p><img src="javascript:x" alt="Logo"></p>'), [{ type: 'paragraph', content: [t('Logo')] }]);
});

test('nesting past the limit keeps its words with one notice, and the blocks still validate', () => {
  const deep = readHtml(`${'<div>'.repeat(200)}deep${'</div>'.repeat(200)}<p>after</p>`);
  assert.deepEqual(deep.blocks, [{ type: 'paragraph', content: [t('deep')] }, { type: 'paragraph', content: [t('after')] }]);
  assert.deepEqual(deep.notices, [{ code: 'nesting_kept_as_text', path: '/blocks', line: 1, lines: 1 }]);
  valid(fromHtml(`${'<ul><li>x'.repeat(300)}`));
  valid(fromHtml(`<p>${'<b><i>'.repeat(300)}x</p>`));
});

test('fromHtml never throws: no text, an unclosed tag or quote, a stray close', () => {
  for (const html of [undefined, '', '<', '<a title="x', '<p>a</b></i>b', '<!-- open', '<script>x', '</p></ul>']) {
    const blocks = fromHtml(html);
    valid(blocks);
  }
  assert.deepEqual(fromHtml('<p>a</b></i>b'), [{ type: 'paragraph', content: [t('ab')] }]);
});
