// SPDX-License-Identifier: Apache-2.0
// Every importer maps a source's metadata to the same doc fields: one sample per format, each stating title
// Guide, language Norwegian, author Ada, date 2 December 2026 and tag docs in its own words, gives the same
// title and meta. The samples are synthetic; the fetch is a fake.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { zip } from './zip.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-meta-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const GUIDE = { title: 'Guide', meta: { lang: 'nb', author: 'Ada', date: '2026-12-02', tags: ['docs'] } };
const FRONT = '---\ntitle: Guide\nlanguage: Norwegian\nauthor: Ada\ndate: 2 December 2026\ntags: docs\n---\nText\n';

const container = '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';
const opf = `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:title>Guide</dc:title><dc:language>nb</dc:language><dc:creator>Ada</dc:creator><dc:date>2026-12-02</dc:date><dc:subject>docs</dc:subject></metadata>
<manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>`;

const SAMPLES = {
  'guide.md': FRONT,
  'guide.html': '<!DOCTYPE html><html lang="nb"><head><title>Guide</title><meta name="author" content="Ada"><meta name="date" content="2 December 2026"><meta name="keywords" content="docs"></head><body><p>Text</p></body></html>',
  'guide.ipynb': JSON.stringify({
    nbformat: 4, nbformat_minor: 5,
    metadata: { title: 'Guide', lang: 'Norwegian', authors: [{ name: 'Ada' }], date: 'December 2, 2026', tags: ['docs'], kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } },
    cells: [{ cell_type: 'markdown', metadata: {}, source: ['Text\n'] }],
  }),
  'guide.org': '#+TITLE: Guide\n#+LANGUAGE: nb\n#+AUTHOR: Ada\n#+DATE: <2026-12-02 Wed>\n#+FILETAGS: :docs:\n\nText\n',
  'guide.epub': zip([
    { name: 'mimetype', data: 'application/epub+zip', store: true },
    { name: 'META-INF/container.xml', data: container },
    { name: 'EPUB/package.opf', data: opf },
    { name: 'EPUB/c1.xhtml', data: '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Start</title></head><body><p>Text</p></body></html>' },
  ]),
};

async function call(args, fetch) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, fetch };
  r.status = await main(args, io);
  return r;
}
const head = (doc) => ({ title: doc.title, meta: doc.meta });

for (const [name, data] of Object.entries(SAMPLES)) {
  test(`import ${name}: title Guide, meta.lang nb, meta.author Ada, meta.date 2026-12-02, meta.tags [docs]`, async () => {
    const file = path.join(tmp, name);
    const out = path.join(tmp, `${name}.json`);
    fs.writeFileSync(file, data);
    const r = await call(['import', file, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(head(JSON.parse(fs.readFileSync(out, 'utf8'))), GUIDE);
  });
}

test('a folder of mixed sources gives each doc the same fields', async () => {
  const dir = path.join(tmp, 'mixed');
  fs.mkdirSync(dir);
  for (const name of ['guide.md', 'guide.html', 'guide.ipynb', 'guide.org']) fs.writeFileSync(path.join(dir, name.replace('guide', name.split('.')[1])), SAMPLES[name]);
  const out = path.join(tmp, 'mixed-out');
  const r = await call(['import', dir, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  for (const doc of ['md', 'html', 'ipynb', 'org']) assert.deepEqual(head(JSON.parse(fs.readFileSync(path.join(out, `${doc}.json`), 'utf8'))), GUIDE, doc);
});

test('import <address>: the same fields, and meta.source the address', async () => {
  const href = 'https://example.org/guide.md';
  const fetch = async (url) => (url === href ? new Response(FRONT, { status: 200, headers: { 'content-type': 'text/markdown' } }) : new Response('no', { status: 404 }));
  const out = path.join(tmp, 'url.json');
  const r = await call(['import', href, '-o', out], fetch);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(head(JSON.parse(fs.readFileSync(out, 'utf8'))), { title: 'Guide', meta: { ...GUIDE.meta, source: href } });
});

test('import Guide.csv: its file name is the title, as the mapping trims it; a CSV states no meta', async () => {
  const file = path.join(tmp, 'Guide.csv');
  fs.writeFileSync(file, 'a,b\n1,2\n');
  const r = await call(['import', file]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(head(JSON.parse(r.stdout)), { title: 'Guide', meta: undefined });
});
