// A picture on a line of its own imports as an image block: a paragraph that is only ![alt](src),
// or an HTML block of one <img>. An image among words, a linked image, a row of badges and a refused
// address read as before, an <img>'s alt shows where a browser shows it, and round-trip mode keeps
// an image of src and alt in its own Markdown.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderPortableDocument } from '@portable-doc/react';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, toMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const read = (md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true }, md);
  return blocks;
};

test('a paragraph that is only ![alt](src) is an image block', () => {
  assert.deepEqual(read('![Team photo](/img/team.png)'), [{ type: 'image', src: '/img/team.png', alt: 'Team photo' }]);
  assert.deepEqual(read('![](https://example.com/a.png)'), [{ type: 'image', src: 'https://example.com/a.png' }]);
  assert.deepEqual(read('# Notes\n\n![A *diagram*](./d.svg)\n\nAfter.'), [
    { type: 'heading', level: 1, content: [t('Notes')] },
    { type: 'image', src: './d.svg', alt: 'A diagram' },
    { type: 'paragraph', content: [t('After.')] },
  ]);
});

test('an HTML block of one <img>, in <p>, <div> or <center> or alone, is an image block with its src, alt, width and height', () => {
  assert.deepEqual(read('<p align="center"><img src="/logo.png" alt="Logo" width="200"></p>'), [{ type: 'image', src: '/logo.png', alt: 'Logo', width: 200 }]);
  assert.deepEqual(read('<div>\n  <img alt=\'A &amp; B\' src="./a.png" height="50%" />\n</div>'), [{ type: 'image', src: './a.png', alt: 'A & B', height: '50%' }]);
  assert.deepEqual(read('<img src=https://example.com/a.png>'), [{ type: 'image', src: 'https://example.com/a.png' }]);
});

test('an image beside words, a linked image, a row of badges and a refused address read as before', () => {
  const link = (href, label) => ({ type: 'link', href, children: [t(label)] });
  assert.deepEqual(read('See ![A](/a.png) here'), [{ type: 'paragraph', content: [t('See '), link('/a.png', 'A'), t(' here')] }]);
  // A linked image and a row of badges stay one paragraph, their links in it.
  for (const md of ['[![A](/a.png)](https://example.com)', '![A](/a.png) ![B](/b.png)']) {
    const blocks = read(md);
    assert.deepEqual(blocks.map((b) => b.type), ['paragraph'], md);
    assert.match(JSON.stringify(blocks), /"type":"link"/, md);
  }
  // A refused address gives no image; its alt shows as words, as a browser shows it.
  assert.deepEqual(read('![d](javascript:alert(1))'), [{ type: 'paragraph', content: [t('d')] }]);
  assert.deepEqual(read('<p><img src="javascript:alert(1)" alt="d"></p>'), [{ type: 'paragraph', content: [t('d')] }]);
  // Text, a second picture, or a link around it: not one picture, so the HTML block is its text, an alt with it.
  assert.deepEqual(read('<p><img src="/a.png" alt="A"> Logo</p>'), [{ type: 'paragraph', content: [t('A Logo')] }]);
  assert.deepEqual(read('<p><img src="/a.png"><img src="/b.png"></p>'), []);
  assert.deepEqual(read('<p><a href="/x"><img src="/a.png"></a></p>'), []);
});

test('round-trip mode keeps an image of src and alt in its own ![alt](src) form', () => {
  for (const image of [{ type: 'image', src: 'https://example.com/a.png', alt: 'A' }, { type: 'image', src: '/img/b.png' }]) {
    const { markdown, lost } = toMarkdown([image], { mode: 'round-trip' });
    assert.deepEqual(lost, [], JSON.stringify(image));
    assert.doesNotMatch(markdown, /portabledoc/);
    assert.deepEqual(fromMarkdown(markdown), [image]);
  }
});

test('a linked badge image preserves both URLs through round-trip Markdown and renders a single <a> in HTML', () => {
  const blocks = read('[![Build](https://example.com/badge.svg)](https://example.com/build)');
  assert.deepEqual(blocks, [
    {
      type: 'paragraph',
      content: [
        {
          type: 'link',
          href: 'https://example.com/build',
          children: [{ type: 'link', href: 'https://example.com/badge.svg', children: [t('Build')] }],
        },
      ],
    },
  ]);
  const { markdown, lost } = toMarkdown(blocks, { mode: 'round-trip' });
  assert.deepEqual(lost, []);
  assert.deepEqual(fromMarkdown(markdown), blocks);
  const html = renderPortableDocument(blocks);
  assert.equal(html, '<p><a href="https://example.com/build"><span>Build</span></a></p>');
});

test('an HTML <img> whose address is refused or missing keeps its alt as words, and never its address', () => {
  // A browser shows the alt of a picture it cannot load: the import keeps it as text.
  for (const src of ['javascript:alert(1)', 'JaVaScRiPt:x', 'java&#x09;script:x', '&#106;avascript:x', 'vbscript:x', 'data:text/html,x', '//evil.example/a.png', '']) {
    for (const md of [`<img src="${src}" alt="Logo">`, `<p align="center"><img src="${src}" alt="Logo"></p>`, `Logo is <img src="${src}" alt="Logo"> here`]) {
      const blocks = read(md);
      const json = JSON.stringify(blocks);
      assert.match(json, /Logo/, md);
      assert.doesNotMatch(json, /script:|data:text|evil\.example|&#/i, md);
      assert.doesNotMatch(json, /"(?:src|href)"/, md);
    }
  }
  assert.deepEqual(read('<img alt="Logo">'), [{ type: 'paragraph', content: [t('Logo')] }]);
  assert.deepEqual(read('<div><img alt="A &amp; B"><img alt=C></div>'), [{ type: 'paragraph', content: [t('A & BC')] }]);
  // An empty, blank or missing alt shows nothing, as in a browser.
  for (const alt of ['alt=""', 'alt="  "', 'alt', '']) assert.deepEqual(read(`<img src="javascript:x" ${alt}>`), [], alt);
  // A figure whose picture is refused is its words: the alt and the caption.
  assert.deepEqual(read('<figure><img src="javascript:x" alt="Chart"><figcaption>Sales</figcaption></figure>'), [{ type: 'paragraph', content: [t('Chart Sales')] }]);
  // A safe address still gives the image block.
  assert.deepEqual(read('<img src="/a.png" alt="Logo">'), [{ type: 'image', src: '/a.png', alt: 'Logo' }]);
});
