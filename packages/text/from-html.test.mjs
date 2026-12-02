// SPDX-License-Identifier: Apache-2.0
// fromHtml and readHtml read an HTML page into the blocks its Markdown forms give: headings, paragraphs,
// lists, checklists, quotes, code, dividers, images and figures, with marks and links; the doc passes validate.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromHtml, readHtml } from './index.js';

const t = (value) => ({ type: 'text', value });
const valid = (blocks) => assert.deepEqual(validate({ blocks }), { ok: true });

const PAGE = `<!doctype html>
<html><head><title>Field  guide</title><style>p { color: red }</style><script>alert("<p>no</p>")</script></head>
<body>
<!-- a comment -->
<h1>Field <em>guide</em></h1>
<h3>Setup</h3>
<p>Read <b>this</b>, <i>that</i>, <s>old</s> and <code>npm run check</code> in <a href="https://example.com/docs">the docs</a>.<br>Next line.</p>
<ul><li>one<ul><li>deeper</li></ul></li><li>two</li></ul>
<ol start="3"><li>third</li><li>fourth</li></ol>
<ul><li><input type="checkbox" checked> done</li><li><input type="checkbox"> todo</li></ul>
<blockquote><p>Quoted words.</p></blockquote>
<pre><code class="language-js">const a = 1;
if (a &lt; 2) go();
</code></pre>
<hr>
<p><img src="https://example.com/a.png" alt="A chart" width="300"></p>
<figure><img src="https://example.com/b.png" alt="B"><figcaption>The <b>B</b> figure</figcaption></figure>
<div><span>Unknown</span> <marquee>tags</marquee> keep text.</div>
</body></html>
`;

const BLOCKS = [
  { type: 'heading', level: 1, content: [t('Field '), { type: 'em', children: [t('guide')] }] },
  { type: 'heading', level: 3, content: [t('Setup')] },
  {
    type: 'paragraph',
    content: [
      t('Read '), { type: 'strong', children: [t('this')] }, t(', '), { type: 'em', children: [t('that')] }, t(' '),
      { type: 'strikethrough', children: [t('old')] }, t(' and '), { type: 'code', value: 'npm run check' }, t(' in '),
      { type: 'link', href: 'https://example.com/docs', children: [t('the docs')] }, t('.\nNext line.'),
    ],
  },
  { type: 'list', ordered: false, items: [{ content: [t('one')], children: [{ type: 'list', ordered: false, items: [[t('deeper')]] }] }, [t('two')]] },
  { type: 'list', ordered: true, items: [[t('third')], [t('fourth')]], start: 3 },
  { type: 'list', ordered: false, task: true, items: [{ content: [t('done')], checked: true }, { content: [t('todo')], checked: false }] },
  { type: 'blockquote', content: [t('Quoted words.')] },
  { type: 'code', value: 'const a = 1;\nif (a < 2) go();', lang: 'js' },
  { type: 'divider' },
  { type: 'image', src: 'https://example.com/a.png', alt: 'A chart', width: 300 },
  { type: 'figure', caption: 'The B figure', child: { type: 'image', src: 'https://example.com/b.png', alt: 'B' } },
  { type: 'paragraph', content: [t('Unknown tags keep text.')] },
];

test('a page with every tag read gives its blocks, its title, and a doc that passes validate', () => {
  assert.deepEqual(readHtml(PAGE), { blocks: BLOCKS, title: 'Field guide' });
  assert.deepEqual(fromHtml(PAGE), BLOCKS);
  valid(BLOCKS);
});

test('a page with no title has none, and an open <p> or <li> closes where a browser closes it', () => {
  assert.deepEqual(readHtml('<p>one<p>two<ul><li>a<li>b</ul>loose words'), {
    blocks: [
      { type: 'paragraph', content: [t('one')] },
      { type: 'paragraph', content: [t('two')] },
      { type: 'list', ordered: false, items: [[t('a')], [t('b')]] },
      { type: 'paragraph', content: [t('loose words')] },
    ],
  });
});

test('an unsafe address is no link and no image, its words kept; entities are decoded', () => {
  const blocks = fromHtml('<p><a href="javascript:alert(1)">click</a> &amp; <a href="./next.html">next</a>&nbsp;page</p><p><img src="javascript:x" alt="pic"></p>');
  assert.deepEqual(blocks, [
    { type: 'paragraph', content: [t('click & '), { type: 'link', href: './next.html', children: [t('next')] }, t(' page')] },
    { type: 'paragraph', content: [t('pic')] },
  ]);
  valid(blocks);
});

test('nesting past the tree limit keeps its words and still passes validate; broken markup never throws', () => {
  const lists = fromHtml(`${'<ul><li>'.repeat(500)}deep`);
  valid(lists);
  assert.match(JSON.stringify(lists), /"deep"/);
  const marks = fromHtml(`<p>${'<b><i>'.repeat(2000)}bold`);
  valid(marks);
  assert.match(JSON.stringify(marks), /"bold"/);
  for (const html of ['', '<', '<p', '<a href="x', '</p></ul>text', '<pre>', '<!--', '<script>', 42, null]) valid(fromHtml(html));
  assert.deepEqual(fromHtml('a < b <p class="x>y">c</p>'), [{ type: 'paragraph', content: [t('a < b')] }, { type: 'paragraph', content: [t('c')] }]);
});
