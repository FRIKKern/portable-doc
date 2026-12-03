// Copy as rich text: the payload is the email writer's HTML and toPlainText's text, for the whole
// doc or one section, and a browser that blocks rich clipboard writes gets the text alone.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toEmailHtml, toPlainText } from '@portable-doc/text';
import { copyRich, richCopyOf, sectionCopyOf } from './playground/rich-copy.js';
import { sectionDoc } from './playground/section-export.js';

const t = (value) => ({ type: 'text', value });
const doc = () => ({
  title: 'Guide',
  blocks: [
    { type: 'heading', level: 2, text: 'Overview' },
    { type: 'list', ordered: false, items: [[t('Fast')], [t('Small <and> safe')]] },
    { type: 'heading', level: 2, text: 'Details' },
    { type: 'table', head: [[t('Name')], [t('Size')]], rows: [[[t('a')], [t('1')]]] },
    { type: 'paragraph', content: [{ type: 'text', value: 'See ' }, { type: 'text', value: 'the site', marks: [{ type: 'link', href: 'https://example.com/' }] }] },
  ],
});

test('the payload is toEmailHtml and toPlainText of the doc', () => {
  const d = doc();
  const payload = richCopyOf(d);
  assert.deepEqual(payload, { html: toEmailHtml(d), text: toPlainText(d) });
  assert.match(payload.html, /<a [^>]*href="https:\/\/example\.com\/"/);
  assert.match(payload.html, /<table/);
  assert.match(payload.html, /<li/);
  assert.match(payload.html, /&lt;and&gt;/, 'the writer escapes the text');
});

test('Copy section gives the section only', () => {
  const d = doc();
  const payload = sectionCopyOf(d, '/blocks/2');
  const cut = sectionDoc(d, '/blocks/2').doc;
  assert.deepEqual(payload, { html: toEmailHtml(cut), text: toPlainText(cut) });
  assert.match(payload.text, /Details/);
  assert.doesNotMatch(payload.text, /Overview|Fast/);
  assert.equal(sectionCopyOf(d, '/blocks/1'), null, 'a list starts no section');
  assert.equal(sectionCopyOf(undefined, '/blocks/0'), null);
});

test('no doc, or one over the size limit, gives nothing to copy', () => {
  assert.equal(richCopyOf(undefined), null);
  assert.equal(richCopyOf(doc(), 10), null);
  assert.notEqual(richCopyOf(doc(), 10_000), null);
});

class Item {
  constructor(parts) {
    this.parts = parts;
  }
}

test('a browser that takes a ClipboardItem gets text/html and text/plain in one write', async () => {
  const payload = richCopyOf(doc());
  const writes = [];
  const plain = [];
  const clipboard = { write: async (items) => void writes.push(items) };
  const copied = await copyRich(payload, { clipboard, Item, copyPlain: async (t) => (plain.push(t), true) });
  assert.deepEqual(copied, { result: 'rich' });
  assert.equal(plain.length, 0);
  assert.equal(writes.length, 1);
  const { parts } = writes[0][0];
  assert.deepEqual(Object.keys(parts).sort(), ['text/html', 'text/plain']);
  assert.equal(await parts['text/html'].text(), payload.html);
  assert.equal(await parts['text/plain'].text(), payload.text);
  assert.equal(parts['text/html'].type, 'text/html');
});

test('a clipboard that rejects ClipboardItem, or a browser without one, gets the plain-text fallback with a note', async () => {
  const payload = richCopyOf(doc());
  for (const options of [
    { clipboard: { write: async () => { throw new Error('NotAllowedError'); } }, Item },
    { clipboard: { write: async () => assert.fail('no ClipboardItem, no rich write') }, Item: undefined },
  ]) {
    const plain = [];
    const copied = await copyRich(payload, { ...options, copyPlain: async (t) => (plain.push(t), true) });
    assert.equal(copied.result, 'plain');
    assert.match(copied.note, /plain text/);
    assert.deepEqual(plain, [payload.text]);
  }
  assert.deepEqual(await copyRich(payload, { clipboard: {}, Item: undefined, copyPlain: async () => false }), { result: 'refused' });
  assert.deepEqual(await copyRich(null, { copyPlain: async () => assert.fail('nothing to copy') }), { result: 'refused' });
});
