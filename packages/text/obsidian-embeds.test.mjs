// Obsidian embeds through Markdown: ![[photo.png|300]] alone in a paragraph imports as an image
// block with its size, ![[clip.mp4]] as a video block, ![[Note]] as a wikilink flagged `embed`, and
// round-trip Markdown writes each back as ![[…]].
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown, toPlainText } from './index.js';

const t = (value) => ({ type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content });
const ROUND_TRIP = { mode: 'round-trip' };

test('a picture embed alone in a paragraph is an image block, its size and alt from the embed', () => {
  assert.deepEqual(fromMarkdown('![[diagram one.png|400]]'), [{ type: 'image', src: './diagram%20one.png', alt: 'diagram one', width: 400 }]);
  assert.deepEqual(fromMarkdown('![[photo.jpg]]'), [{ type: 'image', src: './photo.jpg', alt: 'photo' }]);
  assert.deepEqual(fromMarkdown('![[img/photo.WEBP|300x200]]'), [{ type: 'image', src: './img/photo.WEBP', alt: 'photo', width: 300, height: 200 }]);
  assert.deepEqual(fromMarkdown('![[photo.png|The team]]'), [{ type: 'image', src: './photo.png', alt: 'The team' }]);
  assert.deepEqual(fromMarkdown('![[photo.png|The team|250]]'), [{ type: 'image', src: './photo.png', alt: 'The team', width: 250 }]);
  for (const ext of ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif']) {
    assert.equal(fromMarkdown(`![[a.${ext}]]`)[0].type, 'image', ext);
  }
});

test('a picture embed among words is an inline image, as ![alt](src) is', () => {
  assert.deepEqual(fromMarkdown('See ![[photo.png|300]] here'), [para(t('See '), { type: 'link', href: './photo.png', children: [t('photo')] }, t(' here'))]);
});

test('a video embed is a video block', () => {
  assert.deepEqual(fromMarkdown('![[clip.mp4]]'), [{ type: 'video', src: './clip.mp4' }]);
  assert.deepEqual(fromMarkdown('![[talks/my talk.webm]]'), [{ type: 'video', src: './talks/my%20talk.webm' }]);
});

test('a note embed is a wikilink with its embed flag', () => {
  assert.deepEqual(fromMarkdown('![[Note#Setup]]'), [para({ type: 'wikilink', target: 'Note#Setup', embed: true, children: [t('Note#Setup')] })]);
  assert.deepEqual(fromMarkdown('Read ![[Note|the note]].'), [para(t('Read '), { type: 'wikilink', target: 'Note', embed: true, children: [t('the note')] }, t('.'))]);
  assert.deepEqual(fromMarkdown('[[Note]]'), [para({ type: 'wikilink', target: 'Note', children: [t('Note')] })]);
});

test('an embed in inline code or a code block, or after a backslash, stays text', () => {
  assert.deepEqual(fromMarkdown('`![[diagram one.png|400]]`'), [para({ type: 'code', value: '![[diagram one.png|400]]' })]);
  assert.deepEqual(fromMarkdown('```\n![[clip.mp4]]\n```'), [{ type: 'code', value: '![[clip.mp4]]' }]);
  assert.deepEqual(fromMarkdown('\\![[Note]]'), [para(t('!'), { type: 'wikilink', target: 'Note', children: [t('Note')] })]);
});

test('round-trip Markdown writes each embed back as ![[…]], and reads back as the same blocks', () => {
  for (const md of ['![[diagram one.png|400]]\n', '![[photo.png|The team|300x200]]\n', '![[clip.mp4]]\n', '![[Note#Setup]]\n', 'Read ![[Note|the note]] first.\n']) {
    const blocks = fromMarkdown(md);
    const { markdown, lost } = toMarkdown(blocks, ROUND_TRIP);
    assert.deepEqual([markdown, lost], [md, []], md);
    assert.deepEqual(fromMarkdown(markdown), blocks);
  }
});

test('readable writers write a note embed as its link, and a sized picture as ![alt](src)', () => {
  const note = fromMarkdown('![[Note#Setup]]');
  assert.equal(toMarkdown(note), '[[Note#Setup]]\n');
  assert.equal(toPlainText(note), 'Note#Setup\n');
  assert.equal(toMarkdown(fromMarkdown('![[diagram one.png|400]]')), '![diagram one](./diagram%20one.png)\n');
});

test('a ! before a plain wikilink is escaped, so it does not read back as an embed', () => {
  const blocks = [para(t('Wow!'), { type: 'wikilink', target: 'Note', children: [t('Note')] })];
  assert.equal(toMarkdown(blocks), 'Wow\\![[Note]]\n');
  assert.deepEqual(fromMarkdown(toMarkdown(blocks)), blocks);
});
