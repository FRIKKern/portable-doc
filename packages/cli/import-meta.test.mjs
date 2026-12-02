// SPDX-License-Identifier: Apache-2.0
// Every importer `portable-doc import` reads by gives the same facts the same doc fields
// (packages/text/import-meta.js): one sample per format states title Guide, language Norwegian,
// author Ada and date 2 December 2026 the way that format writes them, and each doc holds title
// Guide, meta.lang nb, meta.author Ada and meta.date 2026-12-02. A format with no place for a fact
// states only the rest; a CSV states only its title (its file name) and Confluence storage format none.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fromAsciiDoc, fromConfluence, fromLatex } from '@portable-doc/text';
import { convert, convertHtml, convertOrg } from './commands/import.js';
import { readCsv } from './csv-import.js';
import { readDocx } from './docx-import.js';
import { importEnex } from './enex-import.js';
import { bookDocs, readEpub } from './epub-import.js';
import { main } from './index.js';
import { readNotebook } from './notebook-import.js';
import { zip } from './zip.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-meta-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const GUIDE = { title: 'Guide', meta: { lang: 'nb', author: 'Ada', date: '2026-12-02' } };
const ALL = ['title', 'lang', 'author', 'date'];
const fieldsOf = (doc, keys) => Object.fromEntries(keys.map((k) => [k, k === 'title' ? doc.title : doc.meta?.[k]]));

const container = '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';
const opf = '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Guide</dc:title><dc:language>nb</dc:language><dc:creator>Ada</dc:creator><dc:date>2026-12-02</dc:date></metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>';
const chapter = '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Start</title></head><body><h1>Start</h1><p>Text.</p></body></html>';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const core = '<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"><dc:title>Guide</dc:title><dc:creator>Ada</dc:creator><dc:language>nb</dc:language><dcterms:created>2026-12-02</dcterms:created></cp:coreProperties>';
const enex = '<?xml version="1.0" encoding="UTF-8"?><en-export><note><title>Guide</title><content><![CDATA[<en-note><div>Text.</div></en-note>]]></content><created>20261202T093000Z</created><note-attributes><author>Ada</author></note-attributes></note></en-export>';

// Each format: what it states (the facts it has a place for) and the doc `portable-doc import` makes of it.
const FORMATS = {
  markdown: { states: ALL, doc: () => convert('---\ntitle: Guide\nlang: Norwegian\nauthor: Ada\ndate: 2 December 2026\n---\nText.\n').doc },
  mdx: { states: ALL, doc: () => convert("---\ntitle: Guide\nlanguage: norsk\nauthors: [Ada]\ndate: December 2, 2026\n---\nimport X from './x'\n\nText.\n", false, true).doc },
  html: {
    states: ALL,
    doc: () => convertHtml('<!doctype html><html lang="nb"><head><title>Guide</title><meta name="author" content="Ada"><meta property="article:published_time" content="2026-12-02"></head><body><p>Text.</p></body></html>').doc,
  },
  org: { states: ALL, doc: () => convertOrg('#+TITLE: Guide\n#+AUTHOR: Ada\n#+DATE: <2026-12-02 Wed>\n#+LANGUAGE: nb\n\nText.\n').doc },
  latex: { states: ALL, doc: () => convertOrg('\\documentclass{article}\n\\usepackage[norsk]{babel}\n\\title{Guide}\n\\author{Ada}\n\\date{2 December 2026}\n\\begin{document}\nText.\n\\end{document}\n', false, fromLatex).doc },
  asciidoc: { states: ALL, doc: () => convertOrg('= Guide\nAda\n:lang: Norwegian\n:revdate: 2026/12/02\n\nText.\n', false, fromAsciiDoc).doc },
  notebook: {
    states: ALL,
    doc: () => readNotebook(JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { title: 'Guide', authors: [{ name: 'Ada' }], lang: 'Norwegian', date: '2 December 2026' }, cells: [{ cell_type: 'markdown', metadata: {}, source: 'Text.' }] }), { images: 'guide' }).doc,
  },
  epub: {
    states: ALL,
    doc: () => {
      const book = readEpub(zip([{ name: 'mimetype', data: 'application/epub+zip', store: true }, { name: 'META-INF/container.xml', data: container }, { name: 'EPUB/package.opf', data: opf }, { name: 'EPUB/c1.xhtml', data: chapter }]));
      assert.equal(book.error, undefined);
      return bookDocs(book, { stem: 'guide' })[0].doc;
    },
  },
  docx: {
    states: ALL,
    doc: () => {
      const document = `<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>Text.</w:t></w:r></w:p></w:body></w:document>`;
      const got = readDocx(zip([{ name: 'word/document.xml', data: document }, { name: 'docProps/core.xml', data: core }]));
      assert.equal(got.error, undefined);
      return got.doc;
    },
  },
  // Evernote has no language, and its created date is a time: the day is 2026-12-02.
  enex: {
    states: ['title', 'author'],
    doc: () => {
      const file = path.join(tmp, 'notes.enex');
      fs.writeFileSync(file, enex);
      const out = path.join(tmp, 'enex');
      assert.equal(importEnex(file, out).error, undefined);
      const doc = JSON.parse(fs.readFileSync(path.join(out, 'guide.json'), 'utf8'));
      assert.equal(doc.meta.date, '2026-12-02T09:30:00Z');
      return doc;
    },
  },
  csv: { states: ['title'], doc: () => readCsv('Name,Count\nA,1\n', 'Guide.csv').doc },
  confluence: { states: [], doc: () => convertOrg('<p>Text.</p><ac:structured-macro ac:name="info"><ac:rich-text-body><p>Look.</p></ac:rich-text-body></ac:structured-macro>', false, fromConfluence).doc },
};

for (const [format, { states, doc }] of Object.entries(FORMATS)) {
  test(`${format}: ${states.length ? `the facts it states (${states.join(', ')}) give the same doc fields as every other format` : 'it states no fact, and its doc has none'}`, () => {
    const got = doc();
    assert.deepEqual(fieldsOf(got, states), fieldsOf(GUIDE, states));
    if (!states.length) assert.equal(got.meta, undefined);
  });
}

test('a web address: its Markdown front matter gives the same fields, and meta.source the address', async () => {
  const href = 'https://example.org/guide.md';
  const page = '---\ntitle: Guide\nlang: Norwegian\nauthor: Ada\ndate: 2 December 2026\n---\nText.\n';
  const fetch = async (url) => (url === href ? new Response(page, { status: 200, headers: { 'content-type': 'text/markdown; charset=utf-8' } }) : new Response('no', { status: 404 }));
  const out = path.join(tmp, 'web.json');
  const r = { stderr: '' };
  const status = await main(['import', href, '-o', out], { stdout: () => {}, stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, fetch });
  assert.equal(status, 0, r.stderr);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(fieldsOf(doc, ALL), fieldsOf(GUIDE, ALL));
  assert.equal(doc.meta.source, href);
});
