// Media a note carries as raw HTML imports as blocks: a <figure> of one picture and its <figcaption>
// as a figure, a <video> as a video, and a YouTube or Vimeo player <iframe> as an embed. Any other
// iframe reads as before, with a notice naming its host, and a refused address gives no such block.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { IFRAME_NOT_EMBEDDED, readMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const read = (md) => {
  const result = readMarkdown(md);
  assert.deepEqual(validate({ blocks: result.blocks }), { ok: true }, md);
  return result;
};
const blocks = (md) => read(md).blocks;

const FIGURE = '<figure>\n  <img src="/img/team.png" alt="The team">\n  <figcaption>Our team, <em>2026</em> &amp; friends</figcaption>\n</figure>';
const VIDEO = [
  '<video controls poster="https://example.com/poster.jpg">',
  '  <source src="https://example.com/demo.webm" type="video/webm">',
  '  <source src="https://example.com/demo.mp4" type="video/mp4">',
  '  <track kind="captions" srclang="en" label="English" src="https://example.com/en.vtt">',
  '  Your browser does not play video.',
  '</video>',
].join('\n');
const YOUTUBE = '<iframe width="560" height="315" src="https://www.youtube.com/embed/abc123XYZ_-" frameborder="0" allowfullscreen></iframe>';
const UNKNOWN = '<iframe src="https://maps.example.com/embed?q=1"></iframe>';

test('a note with a figure, a video, a YouTube iframe and an unknown iframe: a figure, a video and an embed, the unknown iframe kept as before with its notice', () => {
  const md = ['Before.', FIGURE, VIDEO, YOUTUBE, UNKNOWN, 'After.'].join('\n\n');
  const { blocks: got, notices } = read(md);
  assert.deepEqual(got, [
    p('Before.'),
    { type: 'figure', child: { type: 'image', src: '/img/team.png', alt: 'The team' }, caption: 'Our team, 2026 & friends' },
    {
      type: 'video',
      src: 'https://example.com/demo.webm',
      poster: 'https://example.com/poster.jpg',
      captions: [{ lang: 'en', src: 'https://example.com/en.vtt' }],
    },
    { type: 'embed', target: 'https://www.youtube.com/embed/abc123XYZ_-' },
    p('After.'),
  ]);
  // The unknown iframe has no words, so as before it gives no block; the notice names where it sat.
  assert.equal(IFRAME_NOT_EMBEDDED, 'iframe_not_embedded');
  assert.deepEqual(notices, [{ code: IFRAME_NOT_EMBEDDED, path: '/blocks/4', line: 17, lines: 1, host: 'maps.example.com' }]);
  assert.deepEqual(blocks(UNKNOWN), []);
});

test('a figure may hold its picture as a Markdown image, and needs no caption', () => {
  assert.deepEqual(blocks('<figure>\n![Chart](https://example.com/c.png)\n<figcaption>Sales</figcaption>\n</figure>'), [
    { type: 'figure', child: { type: 'image', src: 'https://example.com/c.png', alt: 'Chart' }, caption: 'Sales' },
  ]);
  assert.deepEqual(blocks('<figure><p><img src="./a.png" width="200"></p></figure>'), [{ type: 'figure', child: { type: 'image', src: './a.png', width: 200 } }]);
});

test('a figure of words, of two pictures or of a picture among words reads as before', () => {
  assert.deepEqual(blocks('<figure>pic<figcaption>cap</figcaption></figure>'), [p('pic cap')]);
  assert.deepEqual(blocks('<figure><img src="/a.png"><img src="/b.png"></figure>'), []);
  assert.deepEqual(blocks('<figure><img src="/a.png"> Logo<figcaption>Cap</figcaption></figure>'), [p('Logo Cap')]);
});

test('a video on one line is a video block, its src and loop kept', () => {
  assert.deepEqual(blocks('<video src="/clips/demo.mp4" loop controls></video>'), [{ type: 'video', src: '/clips/demo.mp4', loop: true }]);
});

test('youtube-nocookie and Vimeo players are embeds; a title makes the embed a captioned figure', () => {
  assert.deepEqual(blocks('<iframe src="https://www.youtube-nocookie.com/embed/abc123"></iframe>'), [{ type: 'embed', target: 'https://www.youtube-nocookie.com/embed/abc123' }]);
  assert.deepEqual(blocks('<iframe src="https://player.vimeo.com/video/123456?h=9" title="Launch  demo"></iframe>'), [
    { type: 'figure', child: { type: 'embed', target: 'https://player.vimeo.com/video/123456?h=9' }, caption: 'Launch demo' },
  ]);
});

test('an iframe on a trusted host that is no player address is kept as before, with its notice', () => {
  const { blocks: got, notices } = read('<iframe src="https://www.youtube.com/watch?v=abc123"></iframe>');
  assert.deepEqual(got, []);
  assert.deepEqual(notices, [{ code: IFRAME_NOT_EMBEDDED, path: '/blocks/0', line: 1, lines: 1, host: 'www.youtube.com' }]);
});

test('a javascript: src is refused: no figure, video or embed, and the HTML reads as before', () => {
  const refused = read('<iframe src="javascript:alert(1)"></iframe>');
  assert.deepEqual([refused.blocks, refused.notices], [[], []]);
  assert.deepEqual(blocks('<figure><img src="javascript:alert(1)"><figcaption>Cap</figcaption></figure>'), [p('Cap')]);
  for (const md of [
    '<video src="javascript:alert(1)"></video>',
    '<video controls>\n<source src="javascript:alert(1)">\n</video>',
    '<figure>\n![x](javascript:alert(1))\n</figure>',
  ]) assert.ok(blocks(md).every((b) => !['figure', 'video', 'embed'].includes(b.type)), md);
});
