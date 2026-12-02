// Obsidian embeds through Markdown: ![[photo.png|300]] alone in a paragraph imports as an image block
// with its size, ![[clip.mp4]] as a video block, ![[Note#Heading]] as a wikilink kept as an embed,
// and round-trip Markdown writes each back as typed. In code they stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, toMarkdown, toPlainText } from './index.js';

const t = (value) => ({ type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content });
const embed = (target, words = target) => ({ type: 'wikilink', target, embed: true, children: [t(words)] });
const ROUND_TRIP = { mode: 'round-trip' };
const read = (md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true }, md);
  return blocks;
};

test('an image embed alone in a paragraph is an image block: its name as src, spaces as %20, its size from |300 or |300x200', () => {
  assert.deepEqual(read('![[diagram one.png|400]]'), [{ type: 'image', src: 'diagram%20one.png', alt: 'diagram one', width: 400 }]);
  assert.deepEqual(read('![[photo.png]]'), [{ type: 'image', src: 'photo.png', alt: 'photo' }]);
  assert.deepEqual(read('![[shots/Cat.JPEG|300x200]]'), [{ type: 'image', src: 'shots/Cat.JPEG', alt: 'Cat', width: 300, height: 200 }]);
  assert.deepEqual(read('![[photo.webp|A cat asleep]]'), [{ type: 'image', src: 'photo.webp', alt: 'A cat asleep' }]);
  assert.deepEqual(read('![[photo.avif|A cat|250]]'), [{ type: 'image', src: 'photo.avif', alt: 'A cat', width: 250 }]);
});

test('an image embed among words is an inline image, as ![alt](src) is', () => {
  assert.deepEqual(read('See ![[logo.svg]] here.'), read('See ![logo](logo.svg) here.'));
  assert.deepEqual(read('See ![[/img/logo.svg|the logo]] here.'), read('See ![the logo](/img/logo.svg) here.'));
});

test('a video embed is a video block; a note embed is a wikilink with its embed flag', () => {
  assert.deepEqual(read('![[clip.mp4]]'), [{ type: 'video', src: 'clip.mp4' }]);
  assert.deepEqual(read('![[talks/demo day.webm]]'), [{ type: 'video', src: 'talks/demo%20day.webm' }]);
  assert.deepEqual(read('![[Note#Setup]]'), [para(embed('Note#Setup'))]);
  assert.deepEqual(read('Read ![[Note|the note]] first.'), [para(t('Read '), embed('Note', 'the note'), t(' first.'))]);
  assert.deepEqual(read('![[song.mp3]]'), [para(embed('song.mp3'))]);
});

test('in code, escaped, or with an address the import refuses, an embed stays as before', () => {
  assert.deepEqual(read('`![[photo.png]]`'), [para({ type: 'code', value: '![[photo.png]]' })]);
  assert.deepEqual(read('```\n![[photo.png]]\n```'), [{ type: 'code', value: '![[photo.png]]' }]);
  assert.deepEqual(read('\\![[Note]]'), [para(t('!'), { type: 'wikilink', target: 'Note', children: [t('Note')] })]);
  for (const md of ['![[javascript:alert(1).png]]', '![[//host/a.png]]', '![[]]', '![[photo.png|]]']) {
    const found = JSON.stringify(read(md));
    assert.ok(!/"type":"(image|video)"/.test(found), `${md}: ${found}`);
  }
});

test('round-trip Markdown writes each embed back as typed', () => {
  for (const md of ['![[diagram one.png|400]]\n', '![[photo.png]]\n', '![[shots/cat.png|A cat|300x200]]\n', '![[clip.mp4]]\n', '![[Note#Setup]]\n', 'Read ![[Note|the note]] first.\n']) {
    const blocks = fromMarkdown(md);
    const { markdown, lost } = toMarkdown(blocks, ROUND_TRIP);
    assert.deepEqual([markdown, lost], [md, []]);
    assert.deepEqual(fromMarkdown(markdown), blocks);
  }
});

test('readable writers write a note embed as its link, and a ! before a wikilink is escaped', () => {
  const doc = fromMarkdown('![[Note#Setup]]');
  assert.equal(toMarkdown(doc), '[[Note#Setup]]\n');
  assert.equal(toPlainText(doc), 'Note#Setup\n');
  const bang = [para(t('Wow!'), { type: 'wikilink', target: 'Note', children: [t('Note')] })];
  assert.equal(toMarkdown(bang), 'Wow\\![[Note]]\n');
  assert.deepEqual(fromMarkdown(toMarkdown(bang)), bang);
});
