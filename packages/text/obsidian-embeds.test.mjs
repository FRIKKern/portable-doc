// Obsidian embeds through Markdown: ![[picture.png|400]] alone in a paragraph imports as an image
// block, ![[clip.mp4]] as a video block, ![[Note#Heading]] as a wikilink with `embed: true`, and
// round-trip Markdown writes each back as the embed it was.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown, toPlainText } from './index.js';

const t = (value) => ({ type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content });
const embed = (target, words = target) => ({ type: 'wikilink', target, embed: true, children: [t(words)] });
const ROUND_TRIP = { mode: 'round-trip' };

test('an image embed alone in a paragraph is an image block, its size from |400 or |400x300', () => {
  assert.deepEqual(fromMarkdown('![[diagram one.png|400]]'), [{ type: 'image', src: './diagram%20one.png', alt: 'diagram one', width: 400 }]);
  assert.deepEqual(fromMarkdown('![[shots/cover.JPG|400x300]]'), [{ type: 'image', src: './shots/cover.JPG', alt: 'cover', width: 400, height: 300 }]);
  assert.deepEqual(fromMarkdown('![[photo.webp|A sunny day]]'), [{ type: 'image', src: './photo.webp', alt: 'A sunny day' }]);
  assert.deepEqual(fromMarkdown('![[photo.png]]'), [{ type: 'image', src: './photo.png', alt: 'photo' }]);
});

test('a video embed is a video block', () => {
  assert.deepEqual(fromMarkdown('![[clip.mp4]]'), [{ type: 'video', src: './clip.mp4' }]);
});

test('a note embed is a wikilink with its embed flag', () => {
  assert.deepEqual(fromMarkdown('![[Note#Setup]]'), [para(embed('Note#Setup'))]);
  assert.deepEqual(fromMarkdown('See ![[Note|the note]].'), [para(t('See '), embed('Note', 'the note'), t('.'))]);
});

test('among words a picture embed is a link to it, as ![alt](src) is', () => {
  const link = { type: 'link', href: './photo.png', children: [t('photo')] };
  assert.deepEqual(fromMarkdown('See ![[photo.png]] here.'), [para(t('See '), link, t(' here.'))]);
});

test('an embed in inline code, or after a backslash, stays text', () => {
  assert.deepEqual(fromMarkdown('`![[diagram one.png|400]]`'), [para({ type: 'code', value: '![[diagram one.png|400]]' })]);
  assert.deepEqual(fromMarkdown('`![[Note#Setup]]`'), [para({ type: 'code', value: '![[Note#Setup]]' })]);
  assert.deepEqual(fromMarkdown('\\![[Note]]'), [para(t('!'), { type: 'wikilink', target: 'Note', children: [t('Note')] })]);
});

test('round-trip Markdown writes each embed back as it was', () => {
  for (const md of ['![[diagram one.png|400]]\n', '![[shots/cover.JPG|400x300]]\n', '![[Note#Setup]]\n', '![[clip.mp4]]\n']) {
    const blocks = fromMarkdown(md);
    const { markdown, lost } = toMarkdown(blocks, ROUND_TRIP);
    assert.deepEqual([markdown, lost], [md, []], md);
    assert.deepEqual(fromMarkdown(markdown), blocks, md);
  }
});

test('readable writers write a note embed as Markdown keeps it and plain text as its words, a clip as a link', () => {
  const note = fromMarkdown('![[Note#Setup]]');
  assert.equal(toMarkdown(note), '![[Note#Setup]]\n');
  assert.equal(toPlainText(note).trim(), 'Note#Setup');
  assert.equal(toMarkdown(fromMarkdown('![[clip.mp4]]')), '[Video](./clip.mp4)\n');
});

test('a plain wikilink after a "!" is written with the "!" escaped, so it does not read back as an embed', () => {
  const blocks = [para(t('Wow!'), { type: 'wikilink', target: 'Note', children: [t('Note')] })];
  const md = toMarkdown(blocks);
  assert.equal(md, 'Wow\\![[Note]]\n');
  assert.deepEqual(fromMarkdown(md), blocks);
});
