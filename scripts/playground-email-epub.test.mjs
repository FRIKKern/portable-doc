// The playground's Email tab and Download EPUB: toEmailHtml of the doc, and the EPUB 3 package
// `portable-doc book` writes, zipped in the browser's way (CompressionStream, else stored).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import zlib from 'node:zlib';
import { toEmailHtml } from '@portable-doc/text';
import { crc32 } from '../packages/cli/zip-bytes.js';
import { bookEntriesOf, epubOf } from './playground/epub.js';
import { copyOf, downloadOf, outputsOf } from './playground/outputs.js';

const doc = {
  title: 'Harbour guide',
  meta: { lang: 'nb' },
  blocks: [
    { type: 'heading', level: 2, text: 'Tides' },
    { type: 'paragraph', text: 'High water at noon & low at six.' },
    { type: 'heading', level: 3, text: 'Moorings' },
    { type: 'paragraph', text: 'Ring the harbour master.' },
  ],
};
// What the chapter HTML looks like from the renderer with headingIds: ids, a void tag, &nbsp;.
const html = '<h2 id="tides">Tides</h2><p>High water at noon &amp; low&nbsp;at six.<br></p><h3 id="moorings">Moorings</h3><p>Ring the harbour master.</p>';
const fixed = { uuid: '00000000-0000-5000-a000-000000000000', modified: '2026-01-02T03:04:05.678Z' };

// The entries of a zip, in order, by their local headers: [{ name, method, data }], each CRC32 checked.
function unzip(bytes) {
  const buf = Buffer.from(bytes);
  const out = [];
  let at = 0;
  while (buf.readUInt32LE(at) === 0x04034b50) {
    const method = buf.readUInt16LE(at + 8);
    const size = buf.readUInt32LE(at + 18);
    const nameLength = buf.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + buf.readUInt16LE(at + 28);
    const name = buf.subarray(at + 30, at + 30 + nameLength).toString('utf8');
    const data = method === 8 ? zlib.inflateRawSync(buf.subarray(start, start + size)) : buf.subarray(start, start + size);
    assert.equal(crc32(data), buf.readUInt32LE(at + 14), `${name}: CRC32`);
    out.push({ name, method, data: data.toString('utf8') });
    at = start + size;
  }
  assert.equal(buf.readUInt32LE(at), 0x02014b50, 'the central directory follows the entries');
  return out;
}

test('the Email tab shows toEmailHtml of the doc, and Download saves it as .html named after the title', () => {
  const view = outputsOf(doc);
  assert.equal(view.email, toEmailHtml(doc));
  assert.match(view.email, /^<div style="[^"]*max-width:600px/);
  assert.doesNotMatch(view.email, /class=|<style/);
  assert.deepEqual(downloadOf('email', view, JSON.stringify(doc), undefined, doc), { name: 'harbour-guide.html', type: 'text/html;charset=utf-8', text: view.email });
  assert.deepEqual(copyOf('email', view, '{}'), { label: 'email HTML', text: view.email });
  assert.equal(downloadOf('email', { email: '' }, '{}'), null);
});

test('the EPUB entries start with a stored mimetype, then the container, package, nav and one XHTML chapter', () => {
  const entries = bookEntriesOf(doc, html, { css: 'p { margin: 0 }', ...fixed });
  assert.deepEqual(entries[0], { name: 'mimetype', data: 'application/epub+zip', store: true });
  assert.deepEqual(entries.map((e) => e.name), ['mimetype', 'META-INF/container.xml', 'EPUB/package.opf', 'EPUB/nav.xhtml', 'EPUB/style.css', 'EPUB/chapter-1.xhtml']);
  const get = (name) => entries.find((e) => e.name === name).data;
  assert.match(get('EPUB/package.opf'), /<dc:title>Harbour guide<\/dc:title>[\s\S]*<dc:language>nb<\/dc:language>[\s\S]*<meta property="dcterms:modified">2026-01-02T03:04:05Z<\/meta>/);
  assert.match(get('EPUB/package.opf'), /<itemref idref="chapter-1"\/>/);
  assert.match(get('EPUB/nav.xhtml'), /<a href="chapter-1\.xhtml">Harbour guide<\/a><ol><li><a href="chapter-1\.xhtml#tides">Tides<\/a><ol><li><a href="chapter-1\.xhtml#moorings">Moorings<\/a><\/li><\/ol><\/li><\/ol>/);
  const chapter = get('EPUB/chapter-1.xhtml');
  assert.match(chapter, /lang="nb" xml:lang="nb"/);
  assert.match(chapter, /<link rel="stylesheet" type="text\/css" href="style.css"\/>/);
  assert.ok(chapter.includes('<br/>') && chapter.includes('&#160;'), chapter);
  const bare = bookEntriesOf(doc, html, fixed);
  assert.ok(!bare.some((e) => e.name === 'EPUB/style.css'), 'no stylesheet, no style.css');
  assert.doesNotMatch(bare.find((e) => e.name === 'EPUB/package.opf').data, /style\.css/);
});

test('Download EPUB zips the entries: mimetype first and stored, the rest deflated, or all stored without CompressionStream', async () => {
  const css = 'p { margin: 0 }';
  const file = await epubOf(doc, html, { css, ...fixed });
  assert.equal(file.name, 'harbour-guide.epub');
  assert.equal(file.type, 'application/epub+zip');
  assert.equal(Buffer.from(file.bytes.subarray(30, 38)).toString(), 'mimetype');
  const zipped = unzip(file.bytes);
  assert.deepEqual(zipped.map((e) => e.name), bookEntriesOf(doc, html, { css, ...fixed }).map((e) => e.name));
  assert.deepEqual(zipped[0], { name: 'mimetype', method: 0, data: 'application/epub+zip' });
  assert.equal(zipped.find((e) => e.name === 'EPUB/package.opf').method, 8, 'deflated');
  const stored = unzip((await epubOf(doc, html, { css, ...fixed, deflate: async () => null })).bytes);
  assert.ok(stored.every((e) => e.method === 0));
  assert.deepEqual(stored.map((e) => e.data), zipped.map((e) => e.data));
});
