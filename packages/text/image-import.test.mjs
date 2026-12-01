// A Markdown paragraph that is only ![alt](src), or an HTML block of one <img> and nothing else,
// imports as an image block. An image among words, a linked image, a row of badges and a refused
// address read as before. Round-trip mode keeps an image of src and alt in its own ![alt](src).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, toMarkdown } from './index.js';

const read = (md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true }, md);
  return blocks;
};
const t = (value) => ({ type: 'text', value });
const hasImage = (blocks) => JSON.stringify(blocks).includes('"type":"image"');

test('a paragraph of one ![alt](src) is an image block; with no alt it has none', () => {
  assert.deepEqual(read('![Team photo](/img/team.png)'), [{ type: 'image', src: '/img/team.png', alt: 'Team photo' }]);
  assert.deepEqual(read('![](https://img.example/a.png)'), [{ type: 'image', src: 'https://img.example/a.png' }]);
  assert.deepEqual(read('# Team\n\n![Team photo](/img/team.png)\n\nAfter.'), [
    { type: 'heading', level: 1, content: [t('Team')] },
    { type: 'image', src: '/img/team.png', alt: 'Team photo' },
    { type: 'paragraph', content: [t('After.')] },
  ]);
});

test('an HTML block of one <img> in wrapper tags gives its src, alt, width and height', () => {
  assert.deepEqual(read('<p align="center"><img src="./logo.png" alt="Logo" width="200"></p>'), [{ type: 'image', src: './logo.png', alt: 'Logo', width: 200 }]);
  assert.deepEqual(read('<img src="https://img.example/a.png" alt="A &amp; B" width="50%" height=80 />'), [
    { type: 'image', src: 'https://img.example/a.png', alt: 'A & B', width: '50%', height: 80 },
  ]);
  assert.deepEqual(read('<div>\n  <img alt=\'Diagram\' src="/d.svg">\n</div>'), [{ type: 'image', src: '/d.svg', alt: 'Diagram' }]);
});

test('an image beside words, a linked image, a row of badges and HTML with more than one <img> read as before', () => {
  assert.deepEqual(read('See ![a](/a.png) here'), [{ type: 'paragraph', content: [t('See '), { type: 'link', href: '/a.png', children: [t('a')] }, t(' here')] }]);
  for (const md of [
    '[![a](/a.png)](https://x.example)',
    '![build](/build.svg) ![license](/license.svg)',
    '<p><img src="/a.png"><img src="/b.png"></p>',
    '<p><img src="/a.png"> Caption</p>',
    '<a href="/x"><img src="/a.png"></a>',
  ]) assert.ok(!hasImage(read(md)), md);
  assert.deepEqual(read('<p><img src="/a.png"> Caption</p>'), [{ type: 'paragraph', content: [t('Caption')] }]);
});

test('an image whose address the import refuses keeps today\'s rule: its alt as text, or nothing', () => {
  assert.deepEqual(read('![d](javascript:alert(1))'), [{ type: 'paragraph', content: [t('d')] }]);
  assert.deepEqual(read('![](javascript:alert(1))'), []);
  assert.deepEqual(read('<p><img src="javascript:alert(1)" alt="x"></p>'), []);
  assert.deepEqual(read('<img src="&#106;avascript:alert(1)">'), []);
});

test('round-trip mode keeps an image of src and alt in its own ![alt](src)', () => {
  for (const image of [{ type: 'image', src: 'https://img.example/team.png', alt: 'Team photo' }, { type: 'image', src: '/a.png' }]) {
    const { markdown, lost } = toMarkdown([image], { mode: 'round-trip' });
    assert.deepEqual(lost, [], JSON.stringify(image));
    assert.doesNotMatch(markdown, /portabledoc/);
    assert.deepEqual(fromMarkdown(markdown), [image]);
  }
});
