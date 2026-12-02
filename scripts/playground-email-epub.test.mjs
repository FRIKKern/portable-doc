// The playground's Email tab (toEmailHtml) and Download EPUB (the book command's package, zipped in the browser).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import zlib from 'node:zlib';
import { toEmailHtml } from '@portable-doc/text';
import { zip } from '../packages/cli/zip.js';
import { epubEntriesOf, epubOf, zipBytes } from './playground/epub.js';
import { copyOf, downloadOf, emailHtmlOf } from './playground/outputs.js';

const t = (value) => ({ type: 'text', value });
const doc = {
  title: 'Weekly note',
  meta: { lang: 'nb' },
  blocks: [
    { type: 'heading', level: 2, content: [t('Intro')] },
    { type: 'paragraph', content: [t('Hello there.')] },
    { type: 'heading', level: 3, content: [t('More')] },
  ],
};
// The render as the playground draws it: heading ids with its prefix, HTML void tags and &nbsp;.
const html = '<h2 id="pgdoc-intro">Intro</h2><p>Hello<br>there&nbsp;.</p><h3 id="pgdoc-more">More</h3>';
const fixed = { prefix: 'pgdoc-', uuid: '00000000-0000-4000-a000-000000000000', modified: '2026-01-02T03:04:05.678Z' };

/** Each entry of a zip as { name, method, data }, read from its local headers in order. */
function unzip(bytes) {
  const buf = Buffer.from(bytes);
  const out = [];
  for (let at = 0; buf.readUInt32LE(at) === 0x04034b50; ) {
    const method = buf.readUInt16LE(at + 8);
    const size = buf.readUInt32LE(at + 18);
    const nameLength = buf.readUInt16LE(at + 26);
    const name = buf.toString('utf8', at + 30, at + 30 + nameLength);
    const body = buf.subarray(at + 30 + nameLength, at + 30 + nameLength + size);
    out.push({ name, method, data: (method === 8 ? zlib.inflateRawSync(body) : body).toString('utf8') });
    at += 30 + nameLength + size;
  }
  return out;
}

test('Download on the Email tab saves toEmailHtml of the doc, inline-styled, named after its title', () => {
  const view = { email: emailHtmlOf(doc) };
  const file = downloadOf('email', view, '{}', 'paper-surface.css', doc);
  assert.deepEqual(file, { name: 'weekly-note.html', type: 'text/html;charset=utf-8', text: `${toEmailHtml(doc)}\n` });
  const tags = file.text.match(/<[a-z][a-z0-9]*\b[^>]*>/g);
  assert.ok(tags.length > 3, file.text);
  for (const tag of tags) assert.match(tag, / style="[^"]+"/, `every element is styled inline: ${tag}`);
  assert.doesNotMatch(file.text, /class=|<style|<link/);
  assert.deepEqual(copyOf('email', view, '{}'), { label: 'email HTML', text: view.email });
  assert.equal(downloadOf('email', { email: '' }, '{}', 'paper-surface.css', doc), null, 'nothing to save from an empty tab');
});

test('the EPUB entries start with a stored mimetype and hold the package, the nav and one chapter', () => {
  const entries = epubEntriesOf(doc, html, fixed);
  assert.deepEqual(entries[0], { name: 'mimetype', data: 'application/epub+zip', store: true });
  assert.deepEqual(entries.map((e) => e.name), ['mimetype', 'META-INF/container.xml', 'EPUB/package.opf', 'EPUB/nav.xhtml', 'EPUB/style.css', 'EPUB/chapter-1.xhtml']);
  assert.ok(entries.slice(1).every((e) => !e.store), 'only the mimetype is stored by force');
  const [opf, nav, chapter] = ['EPUB/package.opf', 'EPUB/nav.xhtml', 'EPUB/chapter-1.xhtml'].map((n) => entries.find((e) => e.name === n).data);
  assert.match(opf, /<dc:title>Weekly note<\/dc:title>/);
  assert.match(opf, /<dc:language>nb<\/dc:language>/);
  assert.match(opf, /urn:uuid:00000000-0000-4000-a000-000000000000/);
  assert.match(opf, /<meta property="dcterms:modified">2026-01-02T03:04:05Z<\/meta>/);
  assert.match(opf, /<itemref idref="chapter-1"\/>/);
  assert.match(nav, /<nav epub:type="toc" id="toc">/);
  assert.ok(nav.includes('<a href="chapter-1.xhtml">Weekly note</a><ol><li><a href="chapter-1.xhtml#pgdoc-intro">Intro</a><ol><li><a href="chapter-1.xhtml#pgdoc-more">More</a></li></ol></li></ol>'), nav);
  assert.ok(chapter.includes('<p>Hello<br/>there&#160;.</p>'), 'the chapter is XHTML');
  assert.match(chapter, /<html xmlns="http:\/\/www.w3.org\/1999\/xhtml"[^>]* lang="nb"/);
});

test('zipped in the browser: deflated where it helps, the mimetype first and stored, and each entry reads back', async () => {
  const entries = epubEntriesOf(doc, html, { ...fixed, css: 'p { margin: 0 }\n'.repeat(40) });
  const book = await epubOf(doc, html, { ...fixed, css: 'p { margin: 0 }\n'.repeat(40) });
  assert.equal(book.name, 'weekly-note.epub');
  assert.equal(book.type, 'application/epub+zip');
  assert.equal(Buffer.from(book.text.subarray(30, 58)).toString('latin1'), 'mimetypeapplication/epub+zip', 'the mimetype is the first entry, stored, at byte 30');
  const read = unzip(book.text);
  assert.deepEqual(read.map((e) => [e.name, e.data]), entries.map((e) => [e.name, e.data]));
  assert.equal(read[0].method, 0);
  assert.equal(read.find((e) => e.name === 'EPUB/style.css').method, 8, 'CompressionStream deflated the stylesheet');
});

test('without CompressionStream every entry is stored, byte for byte as the book command zips stored entries', async () => {
  const entries = epubEntriesOf(doc, html, fixed);
  const stored = await zipBytes(entries, async () => null);
  assert.ok(Buffer.from(stored).equals(zip(entries.map((e) => ({ ...e, store: true })))));
  assert.ok(unzip(stored).every((e) => e.method === 0));
});
