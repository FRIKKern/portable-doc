// Obsidian embeds through Markdown: ![[photo.png|300]] alone in a paragraph imports as an image
// block with its size, ![[clip.mp4]] as a video block, ![[Note#Heading]] as a wikilink with its
// embed flag; among words an image is a link to it; in code it stays text. Round-trip Markdown
// writes each back as typed, and the readable writers write a note embed as its link.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown, toPlainText } from './index.js';

const t = (value) => ({ type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content });
const embed = (target, words = target) => ({ type: 'wikilink', target, embed: true, children: [t(words)] });
const ROUND_TRIP = { mode: 'round-trip' };

test('an image embed alone in a paragraph is an image block, its size from |400 or |300x200', () => {
  assert.deepEqual(fromMarkdown('![[diagram one.png|400]]'), [{ type: 'image', src: 'diagram%20one.png', alt: 'diagram one', width: 400 }]);
  assert.deepEqual(fromMarkdown('![[shots/photo.JPG|300x200]]'), [{ type: 'image', src: 'shots/photo.JPG', alt: 'photo', width: 300, height: 200 }]);
  assert.deepEqual(fromMarkdown('![[photo.webp|A view of the bay]]'), [{ type: 'image', src: 'photo.webp', alt: 'A view of the bay' }]);
  assert.deepEqual(fromMarkdown('![[photo.avif|A view|120]]'), [{ type: 'image', src: 'photo.avif', alt: 'A view', width: 120 }]);
  assert.deepEqual(fromMarkdown('![[logo.svg]]'), [{ type: 'image', src: 'logo.svg', alt: 'logo' }]);
});

test('a video embed alone is a video block; among words an image is a link to it', () => {
  assert.deepEqual(fromMarkdown('![[clip.mp4]]'), [{ type: 'video', src: 'clip.mp4' }]);
  assert.deepEqual(fromMarkdown('See ![[photo one.png|200]] here.'), [para(t('See '), { type: 'link', href: 'photo%20one.png', children: [t('photo one')] }, t(' here.'))]);
});

test('a note embed is a wikilink with its embed flag, among words or alone', () => {
  assert.deepEqual(fromMarkdown('![[Note#Setup]]'), [para(embed('Note#Setup'))]);
  assert.deepEqual(fromMarkdown('Read ![[Note|the note]] first.'), [para(t('Read '), embed('Note', 'the note'), t(' first.'))]);
  assert.deepEqual(fromMarkdown('[[Note]]'), [para({ type: 'wikilink', target: 'Note', children: [t('Note')] })]);
});

test('an embed in inline code or a code block, or after a backslash, stays text', () => {
  assert.deepEqual(fromMarkdown('`![[photo.png|300]]`'), [para({ type: 'code', value: '![[photo.png|300]]' })]);
  assert.deepEqual(fromMarkdown('```\n![[clip.mp4]]\n```'), [{ type: 'code', value: '![[clip.mp4]]' }]);
  assert.deepEqual(fromMarkdown('\\![[Note]]'), [para(t('!'), { type: 'wikilink', target: 'Note', children: [t('Note')] })]);
});

test('round-trip Markdown writes each embed back as typed, and reads back the same blocks', () => {
  for (const md of ['![[diagram one.png|400]]\n', '![[shots/photo.JPG|300x200]]\n', '![[photo.avif|A view|120]]\n', '![[clip.mp4]]\n', '![[Note#Setup]]\n', 'Read ![[Note|the note]] first.\n']) {
    const blocks = fromMarkdown(md);
    const { markdown, lost } = toMarkdown(blocks, ROUND_TRIP);
    assert.deepEqual([markdown, lost], [md, []]);
    assert.deepEqual(fromMarkdown(markdown), blocks);
  }
});

test('readable writers write a note embed as its link, and a ! before a wikilink is kept as text', () => {
  assert.equal(toMarkdown(fromMarkdown('![[Note#Setup]]')), '[[Note#Setup]]\n');
  assert.equal(toPlainText(fromMarkdown('Read ![[Note|the note]] first.')), 'Read the note first.\n');
  const wow = [para(t('Wow!'), { type: 'wikilink', target: 'Note', children: [t('Note')] })];
  assert.equal(toMarkdown(wow), 'Wow\\![[Note]]\n');
  assert.deepEqual(fromMarkdown(toMarkdown(wow)), wow);
});
