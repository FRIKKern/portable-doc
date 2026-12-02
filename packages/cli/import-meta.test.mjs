// SPDX-License-Identifier: Apache-2.0
// `import` maps every format's title, language, author and date to the same doc fields (import-meta.js
// in @portable-doc/text): one small sample per format, each stating title Guide, Norwegian, author Ada
// and 2 December 2026 its own way. A CSV's only fact is its file name, its title; Confluence storage
// format holds no page facts at all; so neither has a sample here.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { zip } from './zip.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-meta-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const GUIDE = { title: 'Guide', meta: { lang: 'nb', author: 'Ada', date: '2026-12-02' } };
const FRONT = '---\ntitle: Guide\nlanguage: Norwegian\nauthor: Ada\ndate: 2 December 2026\n---\nText.\n';
const OPF = `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:title>Guide</dc:title><dc:language>nb</dc:language><dc:creator>Ada</dc:creator><dc:date>2026-12-02</dc:date></metadata>
<manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>`;
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const CORE = `<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/">
<dc:title>Guide</dc:title><dc:creator>Ada</dc:creator><dc:language>nb</dc:language><dcterms:created>2026-12-02</dcterms:created></cp:coreProperties>`;

const SAMPLES = {
  'guide.md': FRONT,
  'guide.mdx': FRONT,
  'guide.html': '<html lang="nb"><head><title>Guide</title><meta name="author" content="Ada"><meta name="date" content="2026-12-02"></head><body><p>Text.</p></body></html>',
  'guide.org': '#+TITLE: Guide\n#+LANGUAGE: nb\n#+AUTHOR: Ada\n#+DATE: <2026-12-02 Wed>\n\nText.\n',
  'guide.tex': '\\documentclass{article}\n\\usepackage[norsk]{babel}\n\\title{Guide}\n\\author{Ada}\n\\date{2 December 2026}\n\\begin{document}\nText.\n\\end{document}\n',
  'guide.ipynb': JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { title: 'Guide', lang: 'nb', authors: [{ name: 'Ada' }], date: '2026-12-02', kernelspec: { language: 'python' } }, cells: [{ cell_type: 'markdown', metadata: {}, source: 'Text.' }] }),
  'guide.epub': zip([
    { name: 'mimetype', data: 'application/epub+zip', store: true },
    { name: 'META-INF/container.xml', data: '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>' },
    { name: 'EPUB/package.opf', data: OPF },
    { name: 'EPUB/c1.xhtml', data: '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>One</title></head><body><p>Text.</p></body></html>' },
  ]),
  'guide.docx': zip([
    { name: 'word/document.xml', data: `<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>Text.</w:t></w:r></w:p></w:body></w:document>` },
    { name: 'docProps/core.xml', data: CORE },
  ]),
};

async function call(args, fetch) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, fetch };
  r.status = await main(args, io);
  return r;
}
const facts = (doc) => ({ title: doc.title, meta: { lang: doc.meta?.lang, author: doc.meta?.author, date: doc.meta?.date } });

test('every format stating title Guide, Norwegian, author Ada and 2 December 2026 imports to the same fields', async () => {
  for (const [name, data] of Object.entries(SAMPLES)) {
    const file = path.join(tmp, name);
    const out = path.join(tmp, `${name}.json`);
    fs.writeFileSync(file, data);
    const r = await call(['import', file, '-o', out]);
    assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.deepEqual(facts(doc), GUIDE, name);
    assert.equal((await call(['validate', out])).status, 0, `${name} validates`);
  }
});

test('a web address adds meta.source to the same fields, and a front matter tags string becomes a list', async () => {
  const fetch = async () => new Response(FRONT.replace('---\nText', 'tags: docs, guide\n---\nText'), { status: 200, headers: { 'content-type': 'text/markdown' } });
  const out = path.join(tmp, 'url.json');
  const r = await call(['import', 'https://example.org/guide.md', '-o', out], fetch);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(doc.meta, { ...GUIDE.meta, tags: ['docs', 'guide'], source: 'https://example.org/guide.md' });
  assert.equal(doc.title, 'Guide');
});

test('a Word file\'s Title paragraph is its title before core.xml\'s, and a broken core.xml is left out', async () => {
  const file = path.join(tmp, 'titled.docx');
  const body = `<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>Field guide</w:t></w:r></w:p><w:p><w:r><w:t>Text.</w:t></w:r></w:p></w:body></w:document>`;
  for (const [core, want] of [[CORE, { title: 'Field guide', meta: GUIDE.meta }], ['<cp:coreProperties><dc:creator>Ada', { title: 'Field guide' }]]) {
    fs.writeFileSync(file, zip([{ name: 'word/document.xml', data: body }, { name: 'docProps/core.xml', data: core }]));
    assert.equal((await call(['import', file, '-o', path.join(tmp, 'titled.json')])).status, 0);
    const doc = JSON.parse(fs.readFileSync(path.join(tmp, 'titled.json'), 'utf8'));
    assert.deepEqual({ title: doc.title, ...(doc.meta ? { meta: doc.meta } : {}) }, want);
  }
});
