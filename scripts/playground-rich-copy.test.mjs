// The playground's Copy as rich text and Copy section: the email writer's HTML plus plain text on
// the clipboard, and plain text alone when the browser refuses a rich write.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toEmailHtml, toPlainText } from '@portable-doc/text';
import { richCopyLine, richCopyOf, writeRich } from './playground/rich-copy.js';

const t = (value) => ({ type: 'text', value });
const heading = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const doc = {
  title: 'Trip notes',
  blocks: [
    heading(2, 'Packing'),
    { type: 'list', style: 'bullet', items: [{ content: [t('Boots')] }, { content: [t('Map & <compass>')] }] },
    heading(2, 'Costs'),
    { type: 'table', rows: [{ cells: [{ content: [t('Train')] }, { content: [t('40')] }] }] },
    { type: 'paragraph', content: [t('See '), { type: 'text', value: 'the timetable', marks: [{ type: 'link', attrs: { href: 'https://example.com/times' } }] }, t('.')] },
  ],
};

test('the payload for a doc with a heading, a list, a table and a link is toEmailHtml plus toPlainText', () => {
  const payload = richCopyOf(doc);
  assert.deepEqual(payload, { html: toEmailHtml(doc), text: toPlainText(doc) });
  assert.match(payload.html, /<h2[^>]*>Packing<\/h2>/);
  assert.match(payload.html, /<li[^>]*>/);
  assert.match(payload.html, /<table[^>]*>/);
  assert.match(payload.html, /<a [^>]*href="https:\/\/example\.com\/times"/);
  assert.ok(payload.html.includes('Map &amp; &lt;compass&gt;'), 'the writer escapes the text');
  assert.doesNotMatch(payload.html, /<link|<style|class=/, 'it needs no stylesheet');
});

test('Copy section gives that heading and its blocks only', () => {
  const costs = doc.blocks.slice(2);
  for (const path of ['/blocks/2', '/2']) assert.deepEqual(richCopyOf(doc, path), { html: toEmailHtml(costs), text: toPlainText(costs) });
  const packing = richCopyOf(doc, '/blocks/0');
  assert.ok(packing.text.includes('Boots') && !packing.text.includes('Train'), packing.text);
  assert.deepEqual(richCopyOf(doc, '/blocks/1'), { error: 'that heading starts no section' });
  assert.deepEqual(richCopyOf(doc, '/blocks/2/content/0'), { error: 'that heading starts no section' });
});

test('a doc over the size limit is refused', () => {
  assert.deepEqual(richCopyOf(doc, null, 100), { error: 'the doc is too big to copy (over 0.0001 MB)' });
});

class Item {
  constructor(items) {
    this.items = items;
  }
}
const payload = { html: '<p>Hi</p>', text: 'Hi\n' };

test('a clipboard that takes ClipboardItem gets one item with text/html and text/plain', async () => {
  const written = [];
  const clipboard = { write: async (items) => void written.push(items), writeText: async () => assert.fail('no fallback') };
  assert.deepEqual(await writeRich(payload, { clipboard, Item }), { rich: true });
  assert.equal(written.length, 1);
  const [item] = written[0];
  assert.deepEqual(Object.keys(item.items), ['text/html', 'text/plain']);
  assert.equal(await item.items['text/html'].text(), payload.html);
  assert.equal(item.items['text/html'].type, 'text/html');
  assert.equal(await item.items['text/plain'].text(), payload.text);
  assert.equal(richCopyLine({ rich: true }, 'the doc'), 'Copied the doc as rich text: it pastes formatted into Google Docs, Word or an email.');
});

test('a clipboard stand-in that rejects ClipboardItem gets the plain-text fallback', async () => {
  const plain = [];
  const rejects = { write: async () => Promise.reject(new Error('NotAllowedError')), writeText: async (text) => void plain.push(text) };
  const out = await writeRich(payload, { clipboard: rejects, Item });
  assert.deepEqual(out, { rich: false });
  assert.deepEqual(plain, [payload.text]);
  assert.equal(richCopyLine(out, 'the section'), 'Copied the section as plain text only: this browser blocks rich clipboard writes.');
  // No ClipboardItem at all: the same fallback, through the page's own plain copy when it gives one.
  const own = [];
  assert.deepEqual(await writeRich(payload, { clipboard: rejects, Item: undefined, plain: async (text) => (own.push(text), true) }), { rich: false });
  assert.deepEqual(own, [payload.text]);
  // Both refused: the line says so.
  const refused = await writeRich(payload, { clipboard: { write: rejects.write, writeText: async () => Promise.reject(new Error('no')) }, Item });
  assert.deepEqual(refused, { rich: false, failed: true });
  assert.equal(richCopyLine(refused, 'the doc'), 'The browser refused to copy.');
});
