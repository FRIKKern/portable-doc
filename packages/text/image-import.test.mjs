// A paragraph that is only ![alt](src), or an HTML block of one <img> in wrapper tags, imports as
// an image block. An image among words, a linked image, a row of badges and a refused address read
// as before; an image block of src and alt round-trips in its own Markdown.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, toMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const read = (md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true }, md);
  return blocks;
};
const types = (md) => read(md).map((b) => b.type);

test('a paragraph that is only a Markdown image is an image block, its alt the words', () => {
  assert.deepEqual(read('![Team photo](/img/team.png)'), [{ type: 'image', src: '/img/team.png', alt: 'Team photo' }]);
  assert.deepEqual(read('![*Team* photo](https://example.com/a.png)'), [{ type: 'image', src: 'https://example.com/a.png', alt: 'Team photo' }]);
  assert.deepEqual(read('![](./a.png)'), [{ type: 'image', src: './a.png' }]);
  assert.deepEqual(read('# Head\n\n![A](/a.png)\n\nAfter.'), [
    { type: 'heading', level: 1, content: [t('Head')] },
    { type: 'image', src: '/a.png', alt: 'A' },
    { type: 'paragraph', content: [t('After.')] },
  ]);
});

test('an HTML block of one <img> in wrapper tags is an image block with its src, alt, width and height', () => {
  assert.deepEqual(read('<p align="center"><img src="/logo.png" alt="Logo" width="200"></p>'), [{ type: 'image', src: '/logo.png', alt: 'Logo', width: 200 }]);
  assert.deepEqual(read('<div align="center">\n  <img src="https://example.com/a.png" alt="Tom &amp; Jerry" width="50%" height=120 />\n</div>'), [
    { type: 'image', src: 'https://example.com/a.png', alt: 'Tom & Jerry', width: '50%', height: 120 },
  ]);
  assert.deepEqual(read('<img src="/a.png">'), [{ type: 'image', src: '/a.png' }]);
});

test('an image among words, a linked image and a row of badges stay inline, as before', () => {
  assert.deepEqual(read('See ![a](/a.png) here'), [{ type: 'paragraph', content: [t('See '), { type: 'link', href: '/a.png', children: [t('a')] }, t(' here')] }]);
  assert.deepEqual(types('[![a](/a.png)](https://example.com)'), ['paragraph']);
  assert.deepEqual(types('![a](/a.svg) ![b](/b.svg)'), ['paragraph']);
  assert.deepEqual(types('<p><img src="/a.png"> Logo</p>'), ['paragraph']);
  for (const md of ['<p><a href="https://example.com"><img src="/a.png"></a></p>', '<p><img src="/a.png"><img src="/b.png"></p>', '<p><img src="/a.png"><script>x</script></p>']) {
    assert.ok(!read(md).some((b) => b.type === 'image'), md);
  }
});

test('a refused address keeps today\'s rule: the alt as text, the address nowhere', () => {
  assert.deepEqual(read('![d](javascript:alert(1))'), [{ type: 'paragraph', content: [t('d')] }]);
  assert.deepEqual(read('![](javascript:alert(1))'), []);
  for (const md of ['<p><img src="javascript:alert(1)" alt="x"></p>', '<img src="//evil.example/a.png">', '<img alt="x">']) {
    const blocks = read(md);
    assert.ok(!blocks.some((b) => b.type === 'image'), md);
    assert.doesNotMatch(JSON.stringify(blocks), /javascript:|evil/, md);
  }
});

test('round-trip mode keeps an image of src and alt in its own ![alt](src) form', () => {
  for (const doc of [[{ type: 'image', src: '/img/team.png', alt: 'Team photo' }], [{ type: 'image', src: 'https://example.com/a.png' }]]) {
    const { markdown, lost } = toMarkdown(doc, { mode: 'round-trip' });
    assert.deepEqual(lost, [], markdown);
    assert.doesNotMatch(markdown, /portabledoc/);
    assert.deepEqual(fromMarkdown(markdown), doc, markdown);
  }
});
