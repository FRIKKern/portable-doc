// SPDX-License-Identifier: Apache-2.0
// fromHtml reads a page's tags as blocks and marks, its spaces as a browser shows them, and stays
// within validate's limits on any input.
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
<html><head><title>Field notes</title><style>p { color: red }</style><script>if (a < b) alert(1)</script></head>
<body>
<!-- a comment -->
<h1>Field <em>notes</em></h1>
<p>Plain <b>bold</b>, <strong>strong</strong>, <i>it</i>, <em>em</em>, <s>gone</s>, <del>cut</del>, <code>x = 1</code> and <a href="https://example.com/a?b=1&amp;c=2">a link</a>.<br>Next line</p>
<ul>
  <li>one
    <ul><li>one.a</li></ul>
  </li>
  <li>two</li>
</ul>
<ol start="3"><li>three</li><li>four</li></ol>
<ul><li><input type="checkbox" checked> done</li><li><input type="checkbox"> todo</li></ul>
<blockquote><p>Quoted words.</p></blockquote>
<pre><code class="language-js">let a = 1;
if (a &lt; 2) a++;
</code></pre>
<hr>
<p><img src="https://example.com/cat.png" alt="A cat" width="40"></p>
<figure><img src="https://example.com/dog.png" alt="A dog"><figcaption>Our dog</figcaption></figure>
<custom-box>Kept <span>text</span></custom-box>
</body></html>`;

test('a page with every tag fromHtml reads gives its blocks, and they validate', () => {
  const blocks = fromHtml(PAGE);
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, content: [t('Field '), { type: 'em', children: [t('notes')] }] },
    {
      type: 'paragraph',
      content: [
        t('Plain '), { type: 'strong', children: [t('bold')] }, t(', '), { type: 'strong', children: [t('strong')] }, t(', '),
        { type: 'em', children: [t('it')] }, t(', '), { type: 'em', children: [t('em')] }, t(', '),
        { type: 'strikethrough', children: [t('gone')] }, t(', '), { type: 'strikethrough', children: [t('cut')] }, t(', '),
        { type: 'code', value: 'x = 1' }, t(' and '), { type: 'link', href: 'https://example.com/a?b=1&c=2', children: [t('a link')] },
        t('.\nNext line'),
      ],
    },
    { type: 'list', ordered: false, items: [{ content: [t('one')], children: [{ type: 'list', ordered: false, items: [[t('one.a')]] }] }, [t('two')]] },
    { type: 'list', ordered: true, items: [[t('three')], [t('four')]], start: 3 },
    { type: 'list', ordered: false, task: true, items: [{ content: [t('done')], checked: true }, { content: [t('todo')], checked: false }] },
    { type: 'blockquote', content: [t('Quoted words.')] },
    { type: 'code', value: 'let a = 1;\nif (a < 2) a++;', lang: 'js' },
    { type: 'divider' },
    { type: 'image', src: 'https://example.com/cat.png', alt: 'A cat', width: 40 },
    { type: 'figure', caption: 'Our dog', child: { type: 'image', src: 'https://example.com/dog.png', alt: 'A dog' } },
    { type: 'paragraph', content: [t('Kept text')] },
  ]);
  valid(blocks);
  assert.equal(readHtml(PAGE).title, 'Field notes');
  assert.equal('title' in readHtml('<p>x</p>'), false, 'no <title>, no title');
});

test('a browser\'s reading: implied closes, script inside a paragraph, unsafe links, cells and entities', () => {
  assert.deepEqual(fromHtml('<p>one<p>two'), [{ type: 'paragraph', content: [t('one')] }, { type: 'paragraph', content: [t('two')] }]);
  assert.deepEqual(fromHtml('<ul><li>a<li>b</ul>'), [{ type: 'list', ordered: false, items: [[t('a')], [t('b')]] }]);
  assert.deepEqual(fromHtml('<p>a<script>x()</script> b</p>'), [{ type: 'paragraph', content: [t('a b')] }]);
  assert.deepEqual(fromHtml('<p><a href="javascript:alert(1)">click</a></p>'), [{ type: 'paragraph', content: [t('click')] }]);
  assert.deepEqual(fromHtml('<table><tr><td>a</td><td>b</td></tr></table>'), [{ type: 'paragraph', content: [t('a b')] }]);
  assert.deepEqual(fromHtml('<p>  a&nbsp;b &amp;\n c  </p>'), [{ type: 'paragraph', content: [t('a b & c')] }]);
  assert.deepEqual(fromHtml(undefined), []);
});

test('nesting past the limits keeps its words and validates; a tag never closed keeps the rest as text', () => {
  const divs = fromHtml(`${'<div>'.repeat(5000)}deep${'</div>'.repeat(5000)}`);
  assert.deepEqual(divs, [{ type: 'paragraph', content: [t('deep')] }]);
  const lists = fromHtml(`${'<ul><li>'.repeat(300)}x`);
  valid(lists);
  assert.match(JSON.stringify(lists), /"value":"x"/);
  assert.deepEqual(fromHtml('<p>a</p><a href="x'), [{ type: 'paragraph', content: [t('a')] }, { type: 'paragraph', content: [t('<a href="x')] }]);
});
