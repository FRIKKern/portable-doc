// SPDX-License-Identifier: Apache-2.0
// fromHtml reads a page with no DOM: each listed tag as its block or mark, loose HTML closed as a
// browser closes it, script, style and comments left out, unknown tags kept as their text, and
// every result passes validate.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromHtml, readHtml } from './index.js';

const t = (value) => ({ type: 'text', value });
const read = (html) => {
  const blocks = fromHtml(html);
  assert.deepEqual(validate({ blocks }), { ok: true }, html);
  return blocks;
};

const PAGE = `<!doctype html>
<html><head><title>Field &amp; notes</title><style>p { color: red }</style><script>alert("<p>x</p>")</script></head>
<body>
<!-- a comment -->
<h1>Field <em>notes</em></h1>
<h6>Small</h6>
<p>Read <b>bold</b>, <strong>strong</strong>, <i>it</i>, <em>em</em>, <s>gone</s>, <del>old</del>, <code>x = 1</code> and <a href="https://example.com/a?b=1&amp;c=2">a link</a>.<br>Next line.</p>
<ul>
  <li>One</li>
  <li>Two
    <ol start="3"><li>Three</li><li>Four</li></ol>
  </li>
</ul>
<ul><li><input type="checkbox" checked> Done</li><li><input type="checkbox"> Todo</li></ul>
<blockquote><p>Quoted <em>words</em>.</p></blockquote>
<pre><code class="language-js">const a = 1;
if (a &lt; 2) {}
</code></pre>
<hr>
<p><img src="https://example.com/cat.png" alt="A cat" width="200"></p>
<figure><img src="/dog.png" alt="A dog"><figcaption>The dog</figcaption></figure>
<div><span>Loose</span> text<custom-tag> in tags</custom-tag></div>
</body></html>
`;

test('a page with every listed tag gives the expected blocks', () => {
  assert.deepEqual(read(PAGE), [
    { type: 'heading', level: 1, content: [t('Field '), { type: 'em', children: [t('notes')] }] },
    { type: 'heading', level: 6, content: [t('Small')] },
    { type: 'paragraph', content: [
      t('Read '), { type: 'strong', children: [t('bold')] }, t(', '), { type: 'strong', children: [t('strong')] }, t(', '),
      { type: 'em', children: [t('it')] }, t(', '), { type: 'em', children: [t('em')] }, t(', '),
      { type: 'strikethrough', children: [t('gone')] }, t(', '), { type: 'strikethrough', children: [t('old')] }, t(', '),
      { type: 'code', value: 'x = 1' }, t(' and '), { type: 'link', href: 'https://example.com/a?b=1&c=2', children: [t('a link')] },
      t('.\nNext line.'),
    ] },
    { type: 'list', ordered: false, items: [
      [t('One')],
      { content: [t('Two')], children: [{ type: 'list', ordered: true, start: 3, items: [[t('Three')], [t('Four')]] }] },
    ] },
    { type: 'list', ordered: false, task: true, items: [{ content: [t('Done')], checked: true }, { content: [t('Todo')], checked: false }] },
    { type: 'blockquote', content: [t('Quoted '), { type: 'em', children: [t('words')] }, t('.')] },
    { type: 'code', value: 'const a = 1;\nif (a < 2) {}', lang: 'js' },
    { type: 'divider' },
    { type: 'image', src: 'https://example.com/cat.png', alt: 'A cat', width: 200 },
    { type: 'figure', child: { type: 'image', src: '/dog.png', alt: 'A dog' }, caption: 'The dog' },
    { type: 'paragraph', content: [t('Loose text in tags')] },
  ]);
  assert.equal(readHtml(PAGE).title, 'Field & notes');
});

test('loose HTML closes as a browser closes it', () => {
  assert.deepEqual(read('<p>One<p>Two<ul><li>a<li>b</ul>'), [
    { type: 'paragraph', content: [t('One')] },
    { type: 'paragraph', content: [t('Two')] },
    { type: 'list', ordered: false, items: [[t('a')], [t('b')]] },
  ]);
  assert.deepEqual(read('Plain words, no tags.'), [{ type: 'paragraph', content: [t('Plain words, no tags.')] }]);
  assert.deepEqual(read('<p>cut <b>off'), [{ type: 'paragraph', content: [t('cut '), { type: 'strong', children: [t('off')] }] }]);
  assert.deepEqual(read('<p>a < b and c <d</p>'), [{ type: 'paragraph', content: [t('a < b and c')] }]);
});

test('an unsafe address is never kept, and an image among words is a link', () => {
  assert.deepEqual(read('<p><a href="javascript:alert(1)">x</a> <img src="javascript:y" alt="pic"></p>'), [{ type: 'paragraph', content: [t('x pic')] }]);
  assert.deepEqual(read('<p>See <img src="/a.png" alt="the chart"> here</p>'), [
    { type: 'paragraph', content: [t('See '), { type: 'link', href: '/a.png', children: [t('the chart')] }, t(' here')] },
  ]);
  assert.deepEqual(read('<pre class="lang-py">print(1)</pre>'), [{ type: 'code', value: 'print(1)', lang: 'py' }]);
});

test('odd input never throws and stays valid', () => {
  assert.deepEqual(fromHtml(undefined), []);
  assert.deepEqual(read(''), []);
  assert.deepEqual(read('<script>x</script><style>y</style><!-- z -->'), []);
  assert.deepEqual(read('<constructor>w</constructor>'), [{ type: 'paragraph', content: [t('w')] }]);
  const deep = `${'<ul><li>x'.repeat(200)}${'</li></ul>'.repeat(200)}`;
  assert.ok(read(deep).length > 0);
  assert.ok(read(`${'<b>'.repeat(5000)}deep`).length > 0);
});
