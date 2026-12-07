// SPDX-License-Identifier: Apache-2.0
// readHtml keeps a page's <video> and YouTube or Vimeo <iframe> as video and embed blocks, read by
// the Markdown import's own media reader (media-import.js); any other iframe is left out with one
// notice naming its host, and a refused address gives no block.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { IFRAME_NOT_EMBEDDED, readHtml, readMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const read = (html) => {
  const result = readHtml(html);
  assert.deepEqual(validate({ blocks: result.blocks }), { ok: true }, html);
  return result;
};

// Relative paths go through safeUrl as in Markdown: ./ and / are kept, a bare demo.mp4 is not.
const VIDEO = '<video src="./demo.mp4" poster="./p.jpg" controls><track kind="captions" src="./en.vtt"></video>';
const YOUTUBE = '<iframe src="https://www.youtube.com/embed/abc123"></iframe>';

test('a paragraph, a video and a YouTube iframe: a paragraph, a video block and an embed, as the Markdown import reads them', () => {
  const { blocks, notices } = read(`<p>Intro</p>${VIDEO}${YOUTUBE}`);
  const video = { type: 'video', src: './demo.mp4', poster: './p.jpg', captions: [{ src: './en.vtt' }] };
  const embed = { type: 'embed', target: 'https://www.youtube.com/embed/abc123' };
  assert.deepEqual(blocks, [p('Intro'), video, embed]);
  assert.deepEqual(notices, []);
  assert.deepEqual(readMarkdown(`Intro\n\n${VIDEO}\n\n${YOUTUBE}`).blocks, blocks);
});

test('a Vimeo player is an embed, inside a <p> among words too, and its title captions it', () => {
  const vimeo = 'https://player.vimeo.com/video/123456';
  assert.deepEqual(read(`<p>Before <iframe src="${vimeo}"></iframe> after</p>`).blocks, [p('Before'), { type: 'embed', target: vimeo }, p('after')]);
  assert.deepEqual(read(`<div><iframe src="${vimeo}" title="Launch demo"></iframe></div>`).blocks, [
    { type: 'figure', child: { type: 'embed', target: vimeo }, caption: 'Launch demo' },
  ]);
});

test('an iframe of another host is left out with one notice naming its host', () => {
  const { blocks, notices } = read('<p>Map:</p>\n<iframe src="https://maps.example.com/embed?q=1"></iframe>\n<p>End</p>');
  assert.deepEqual(blocks, [p('Map:'), p('End')]);
  assert.deepEqual(notices, [{ code: IFRAME_NOT_EMBEDDED, path: '/blocks', line: 2, lines: 1, host: 'maps.example.com' }]);
});

test('a javascript: address is refused: no video or embed block', () => {
  for (const html of ['<video src="javascript:alert(1)"></video>', '<iframe src="javascript:alert(1)"></iframe>', '<video src="JaVaScRiPt:alert(1)">Old browser</video>']) {
    const { blocks } = read(html);
    assert.ok(!JSON.stringify(blocks).includes('javascript'), html);
    assert.ok(!blocks.some((b) => b.type === 'video' || b.type === 'embed'), html);
  }
});

test('{ } < > in the words beside media stay text', () => {
  const { blocks } = read(`<p>a {b} &lt;c&gt; d</p>${YOUTUBE}<p>{{x}} &lt;/p&gt;</p>`);
  assert.deepEqual(blocks, [p('a {b} <c> d'), { type: 'embed', target: 'https://www.youtube.com/embed/abc123' }, p('{{x}} </p>')]);
});
