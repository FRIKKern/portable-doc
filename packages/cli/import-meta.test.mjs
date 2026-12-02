// SPDX-License-Identifier: Apache-2.0
// The CLI's importers give the one title and meta mapping (packages/text/import-meta.js): each
// sample states title Guide, Norwegian, author Ada and 2 December 2026 the way its format does, and
// each gives title Guide, meta.lang nb, meta.author Ada and meta.date 2026-12-02. Org, reStructuredText,
// AsciiDoc and LaTeX are held to it in packages/text/import-meta.test.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { convert, convertHtml } from './commands/import.js';
import { readDocx } from './docx-import.js';
import { importEnex } from './enex-import.js';
import { bookDocs, readEpub } from './epub-import.js';
import { main } from './index.js';
import { readNotebook } from './notebook-import.js';
import { zip } from './zip.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-meta-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const SAME = { title: 'Guide', meta: { lang: 'nb', author: 'Ada', date: '2026-12-02' } };
const fields = (doc, keys = ['lang', 'author', 'date']) => ({ title: doc.title, meta: Object.fromEntries(keys.map((k) => [k, doc.meta?.[k]])) });

const MARKDOWN = '---\ntitle: Guide\nauthor: Ada\ndate: 2 December 2026\nlanguage: Norwegian\ntags: docs, guide\n---\nBody.\n';

test('Markdown front matter: title, language, author and date as the one mapping, tags a list', () => {
  const { doc } = convert(MARKDOWN);
  assert.deepEqual(fields(doc), SAME);
  assert.deepEqual(doc.meta.tags, ['docs', 'guide']);
});

test('MDX front matter: lang NB, a list of one author and a month-first date', () => {
  assert.deepEqual(fields(convert('---\ntitle: Guide\nauthors: [Ada]\ndate: December 2, 2026\nlang: NB\n---\n\nBody.\n', false, true).doc), SAME);
});

test('HTML: <title>, <html lang> and the head\'s author and date meta', () => {
  const page = '<!doctype html><html lang="nb"><head><title>Guide</title><meta name="author" content="Ada"><meta name="date" content="2 December 2026"></head><body><main><p>Body.</p></main></body></html>';
  assert.deepEqual(fields(convertHtml(page).doc), SAME);
});

test('a web address: the page\'s front matter as the one mapping, and meta.source the address', async () => {
  const fetch = async () => new Response(MARKDOWN, { status: 200, headers: { 'content-type': 'text/markdown; charset=utf-8' } });
  const out = path.join(tmp, 'url.json');
  const io = { stdout: () => {}, stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, fetch };
  assert.equal(await main(['import', 'https://example.org/guide.md', '-o', out], io), 0);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(fields(doc), SAME);
  assert.equal(doc.meta.source, 'https://example.org/guide.md');
});

test('a notebook: its metadata title, authors as Jupyter writes them, lang and date', () => {
  const nb = { nbformat: 4, nbformat_minor: 5, metadata: { title: 'Guide', authors: [{ name: 'Ada' }], lang: 'norsk', date: '2026-12-02', kernelspec: { name: 'python3', language: 'python' } }, cells: [{ cell_type: 'markdown', metadata: {}, source: ['Body.'] }] };
  assert.deepEqual(fields(readNotebook(JSON.stringify(nb)).doc), SAME);
});

test('an EPUB: dc:title, dc:language, dc:creator and dc:date', () => {
  const opf = '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Guide</dc:title><dc:language>nb</dc:language><dc:creator>Ada</dc:creator><dc:date>2026-12-02</dc:date></metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>';
  const book = readEpub(zip([
    { name: 'mimetype', data: 'application/epub+zip' },
    { name: 'META-INF/container.xml', data: '<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>' },
    { name: 'OEBPS/book.opf', data: opf },
    { name: 'OEBPS/c1.xhtml', data: '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>One</title></head><body><p>Body.</p></body></html>' },
  ]));
  assert.equal(book.error, undefined);
  assert.deepEqual(fields(bookDocs(book, { stem: 'guide' })[0].doc), SAME);
});

test('a Word file: docProps/core.xml title, language, creator and created date', () => {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const core = '<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"><dc:title>Guide</dc:title><dc:creator>Ada</dc:creator><dc:language>nb</dc:language><dcterms:created>2026-12-02</dcterms:created></cp:coreProperties>';
  const got = readDocx(zip([
    { name: 'word/document.xml', data: `<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>Body.</w:t></w:r></w:p></w:body></w:document>` },
    { name: 'docProps/core.xml', data: core },
  ]));
  assert.equal(got.error, undefined);
  assert.deepEqual(fields(got.doc), SAME);
});

test('an Evernote export: the note\'s title, its author attribute and created date (a time kept, as Evernote gives one)', () => {
  const file = path.join(tmp, 'notes.enex');
  fs.writeFileSync(file, '<?xml version="1.0" encoding="UTF-8"?><en-export><note><title>Guide</title><content><![CDATA[<en-note><div>Body.</div></en-note>]]></content><created>20261202T093000Z</created><note-attributes><author>Ada</author></note-attributes></note></en-export>');
  const folder = path.join(tmp, 'enex');
  assert.equal(importEnex(file, folder).error, undefined);
  const doc = JSON.parse(fs.readFileSync(path.join(folder, 'guide.json'), 'utf8'));
  assert.deepEqual(fields(doc, ['author', 'date']), { title: 'Guide', meta: { author: 'Ada', date: '2026-12-02T09:30:00Z' } });
});
