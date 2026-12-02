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
<html><head><title>Field &amp; notes</title><style>p { color: red }</style><script>alert("x")</script></head>
<body>
<!-- a comment -->
<h1>Field <em>notes</em></h1>
<p>Plain <b>bold</b>, <strong>strong</strong>, <i>it</i>, <em>em</em>, <s>gone</s>, <del>old</del>,
<code>a &lt; b</code> and <a href="https://example.com/x">a link</a>.<br>Next line <span>kept</span>
<a href="javascript:alert(1)">unsafe</a></p>
<h3>Lists</h3>
<ul>
  <li>one
    <ul><li>inner</li></ul>
  </li>
  <li>two</li>
</ul>
<ol start="3"><li>third</li><li>fourth</ol>
<ul><li><input type="checkbox" checked> done</li><li><input type="checkbox"> todo</li></ul>
<blockquote><p>Said <i>once</i>.</p><p>And again.</p></blockquote>
<pre><code class="language-js">const a = 1;
if (a &lt; 2) {}
</code></pre>
<hr>
<img src="https://example.com/a.png" alt="A cat" width="640" height="360">
<figure><img src="./b.png" alt="B"><figcaption>The <b>B</b> chart</figcaption></figure>
<div>Loose <u>words</u></div>
</body></html>
`;

test('fromHtml reads every tag it names as its block, mark or link, and the result validates', () => {
  const { blocks, title } = readHtml(PAGE);
  assert.equal(title, 'Field & notes');
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, content: [t('Field '), { type: 'em', children: [t('notes')] }] },
    {
      type: 'paragraph',
      content: [
        t('Plain '), { type: 'strong', children: [t('bold')] }, t(', '), { type: 'strong', children: [t('strong')] }, t(', '),
        { type: 'em', children: [t('it')] }, t(', '), { type: 'em', children: [t('em')] }, t(', '),
        { type: 'strikethrough', children: [t('gone')] }, t(', '), { type: 'strikethrough', children: [t('old')] }, t(', '),
        { type: 'code', value: 'a < b' }, t(' and '), { type: 'link', href: 'https://example.com/x', children: [t('a link')] },
        t('.\nNext line kept unsafe'),
      ],
    },
    { type: 'heading', level: 3, content: [t('Lists')] },
    { type: 'list', ordered: false, items: [{ content: [t('one')], children: [{ type: 'list', ordered: false, items: [[t('inner')]] }] }, [t('two')]] },
    { type: 'list', ordered: true, items: [[t('third')], [t('fourth')]], start: 3 },
    { type: 'list', ordered: false, task: true, items: [{ content: [t('done')], checked: true }, { content: [t('todo')], checked: false }] },
    { type: 'blockquote', content: [t('Said '), { type: 'em', children: [t('once')] }, t('. And again.')] },
    { type: 'code', value: 'const a = 1;\nif (a < 2) {}', lang: 'js' },
    { type: 'divider' },
    { type: 'image', src: 'https://example.com/a.png', alt: 'A cat', width: 640, height: 360 },
    { type: 'figure', caption: 'The B chart', child: { type: 'image', src: './b.png', alt: 'B' } },
    { type: 'paragraph', content: [t('Loose words')] },
  ]);
  assert.deepEqual(fromHtml(PAGE), blocks);
  valid(blocks);
});

test('broken or deep HTML never throws: a stray < stays text, a quoted > stays in its tag, deep nesting validates', () => {
  assert.deepEqual(fromHtml(''), []);
  assert.deepEqual(fromHtml(42), []);
  assert.deepEqual(readHtml('<p>x</p>').title, '');
  assert.deepEqual(fromHtml('x 1 < 2 y'), [{ type: 'paragraph', content: [t('x 1 < 2 y')] }]);
  assert.deepEqual(fromHtml('a <b c'), [{ type: 'paragraph', content: [t('a <b c')] }]);
  assert.deepEqual(fromHtml('<a href="https://e.example/?a>b">x</a>'), [{ type: 'paragraph', content: [{ type: 'link', href: 'https://e.example/?a>b', children: [t('x')] }] }]);
  assert.deepEqual(fromHtml('<img src="javascript:x" alt="kept words">'), [{ type: 'paragraph', content: [t('kept words')] }]);
  for (const deep of ['<ul><li>'.repeat(2000) + 'x', '<b><i>'.repeat(5000) + 'x', '<div>'.repeat(10000) + 'x']) {
    const blocks = fromHtml(deep);
    assert.ok(JSON.stringify(blocks).includes('"x"'), 'the words are kept');
    valid(blocks);
  }
});
