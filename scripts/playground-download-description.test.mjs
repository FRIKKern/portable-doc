// The playground's downloaded HTML page: a meta description of the doc's first 30 words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { downloadOf } from './playground/outputs.js';

const view = { html: '<p>Hi</p>', markdown: '# Hi\n', text: 'Hi\n' };
const filler = Array.from({ length: 30 }, (_, i) => `word${i + 1}`).join(' ');
// 40 words: a link, quotes, angle brackets and an ampersand inside a word, then 30 more.
const doc = {
  blocks: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', value: 'Read ' },
        { type: 'text', value: 'the docs', marks: [{ type: 'link', href: 'https://docs.example/guide' }] },
        { type: 'text', value: ` now. She said "quotes" <angle> R&D text ${filler}` },
      ],
    },
  ],
};
const descriptions = (text) => text.match(/<meta name="description"[^>]*>/g) ?? [];

test('the HTML page carries one meta description: 30 words, ending …, no address, escaped', () => {
  const page = downloadOf('html', view, '{}', 'paper-surface.css', doc);
  const first20 = filler.split(' ').slice(0, 20).join(' ');
  const want = `<meta name="description" content="Read the docs now. She said &quot;quotes&quot; &lt;angle&gt; R&amp;D text ${first20}…">`;
  assert.deepEqual(descriptions(page.text), [want], page.text);
  const content = want.slice('<meta name="description" content="'.length, -'">'.length);
  assert.equal(content.split(' ').length, 30);
  assert.ok(!page.text.includes('docs.example'), page.text);
  // It sits in the head, after the title.
  assert.ok(page.text.indexOf('</title>') < page.text.indexOf(want) && page.text.indexOf(want) < page.text.indexOf('</head>'), page.text);
});

test('a doc with no words gets no meta description', () => {
  const imageOnly = { blocks: [{ type: 'image', src: 'https://a.example/x.png', alt: 'A cat' }] };
  for (const d of [imageOnly, { blocks: [] }, undefined]) {
    const page = downloadOf('html', view, '{}', 'paper-surface.css', d);
    assert.deepEqual(descriptions(page.text), [], page.text);
    assert.ok(page.text.includes('<title>doc</title>\n<link rel="stylesheet" href="paper-surface.css">'), page.text);
  }
});

test('JSON, Markdown and text downloads are unchanged', () => {
  assert.deepEqual(downloadOf('render', view, '{"blocks":[]}', undefined, doc), { name: 'doc.json', type: 'application/json', text: '{"blocks":[]}\n' });
  assert.deepEqual(downloadOf('markdown', view, '{}', undefined, doc), { name: 'doc.md', type: 'text/markdown;charset=utf-8', text: '# Hi\n' });
  assert.deepEqual(downloadOf('text', view, '{}', undefined, doc), { name: 'doc.txt', type: 'text/plain;charset=utf-8', text: 'Hi\n' });
});
