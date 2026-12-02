// SPDX-License-Identifier: Apache-2.0
// Every importer maps a source's title, language, author and date to the same doc fields, as
// importMeta maps them: one sample per format, each stating title Guide, language Norwegian,
// author Ada and date 2 December 2026. A web address adds meta.source; a CSV states a title only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fromLatex } from '@portable-doc/text';
import { convert, convertHtml, convertOrg } from './commands/import.js';
import { readCsv } from './csv-import.js';
import { bookDocs, readEpub } from './epub-import.js';
import { main } from './index.js';
import { readNotebook } from './notebook-import.js';
import { zip } from './zip.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-meta-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const SAME = { title: 'Guide', lang: 'nb', author: 'Ada', date: '2026-12-02' };
const fields = (doc) => ({ title: doc.title, lang: doc.meta?.lang, author: doc.meta?.author, date: doc.meta?.date });

const MARKDOWN = '---\ntitle: Guide\nlang: Norwegian\nauthor: Ada\ndate: 2 December 2026\n---\nText.\n';
const PAGE = '<!DOCTYPE html><html lang="nb"><head><title>Guide</title><meta name="author" content="Ada"><meta name="date" content="December 2, 2026"></head><body><p>Text.</p></body></html>';
const NOTEBOOK = JSON.stringify({
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { title: 'Guide', authors: [{ name: 'Ada' }], lang: 'nb', date: '2026-12-02', kernelspec: { name: 'python3', language: 'python' } },
  cells: [{ cell_type: 'markdown', metadata: {}, source: 'Text.' }],
});
const OPF = '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
  + '<dc:title>Guide</dc:title><dc:language>nb</dc:language><dc:creator>Ada</dc:creator><dc:date>2026-12-02</dc:date></metadata>'
  + '<manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>';
const EPUB = zip([
  { name: 'mimetype', data: 'application/epub+zip', store: true },
  { name: 'META-INF/container.xml', data: '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>' },
  { name: 'OEBPS/content.opf', data: OPF },
  { name: 'OEBPS/c1.xhtml', data: '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Guide</title></head><body><p>Text.</p></body></html>' },
]);

const SAMPLES = {
  Markdown: () => convert(MARKDOWN).doc,
  MDX: () => convert(`${MARKDOWN}\n<Note>Hi</Note>\n`, false, true).doc,
  HTML: () => convertHtml(PAGE).doc,
  notebook: () => readNotebook(NOTEBOOK).doc,
  Org: () => convertOrg('#+TITLE: Guide\n#+LANGUAGE: nb\n#+AUTHOR: Ada\n#+DATE: <2026-12-02 Wed>\n\nText.\n').doc,
  LaTeX: () => convertOrg('\\documentclass{article}\n\\usepackage[norsk]{babel}\n\\title{Guide}\n\\author{Ada}\n\\date{2 December 2026}\n\\begin{document}\nText.\n\\end{document}\n', false, fromLatex).doc,
  EPUB: () => bookDocs(readEpub(EPUB), { stem: 'guide' })[0].doc,
};

for (const [format, read] of Object.entries(SAMPLES)) {
  test(`${format}: title Guide, language Norwegian, author Ada and 2 December 2026 import as title Guide, meta.lang nb, meta.author Ada, meta.date 2026-12-02`, () => {
    assert.deepEqual(fields(read()), SAME);
  });
}

test('a web address imports the same fields, and meta.source names where it came from', async () => {
  const fetch = async () => new Response(MARKDOWN, { status: 200, headers: { 'content-type': 'text/markdown' } });
  const out = path.join(tmp, 'web.json');
  const io = { stdout: () => {}, stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, fetch };
  assert.equal(await main(['import', 'https://example.org/guide.md', '-o', out], io), 0);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(fields(doc), SAME);
  assert.equal(doc.meta.source, 'https://example.org/guide.md');
});

test('an EPUB with two creators and subjects gives meta.author and meta.tags as lists', () => {
  const opf = OPF.replace('<dc:creator>Ada</dc:creator>', '<dc:creator>Ada</dc:creator><dc:creator>Bo</dc:creator><dc:subject>Sea</dc:subject><dc:subject>Tide</dc:subject>');
  const book = zip([{ name: 'META-INF/container.xml', data: '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>' }, { name: 'OEBPS/content.opf', data: opf }, { name: 'OEBPS/c1.xhtml', data: '<html><body><p>Text.</p></body></html>' }]);
  const { meta } = bookDocs(readEpub(book), { stem: 'guide' })[0].doc;
  assert.deepEqual([meta.author, meta.tags], [['Ada', 'Bo'], ['Sea', 'Tide']]);
});

test('a CSV states a title only, its file name, and gets no meta', () => {
  const { doc } = readCsv('a,b\n1,2\n', 'Guide.csv');
  assert.equal(doc.title, 'Guide');
  assert.equal(doc.meta, undefined);
});
