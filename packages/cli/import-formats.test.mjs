// SPDX-License-Identifier: Apache-2.0
// The one table of input formats (import-formats.js): every importer on main has a row, and import,
// convert, MCP import and the playground each take every row they should, a row added to the table too.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import * as text from '@portable-doc/text';
import { fileTypeOf, fileTypes } from '../../scripts/playground/file-types.js';
import { FORMATS, handler } from '../mcp/tools/import.js';
import { usage as convertUsage } from './commands/convert.js';
import { importText } from './commands/import.js';
import { isDocx } from './docx-import.js';
import { isEnex } from './enex-import.js';
import { isEpub } from './epub-import.js';
import { isFeed } from './feed-import.js';
import { INPUT_FORMATS, convertFormats, inputFormatOf, mcpFormats } from './import-formats.js';
import { main } from './index.js';
import { isMhtml } from './mhtml-import.js';
import { isTextBundle } from './textbundle-import.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-import-formats-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const FEED = '<?xml version="1.0"?><rss version="2.0"><channel><title>Blog</title><item><title>One</title></item></channel></rss>';
// One small file of each text row, by id; a text row added to the table needs one here.
const SAMPLES = {
  markdown: '# Guide\n\nRun *this* first.\n',
  html: '<html><head><title>Guide</title></head><body><h1>Guide</h1><p>Run <em>this</em>.</p></body></html>',
  ipynb: JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ cell_type: 'markdown', metadata: {}, source: '# Guide' }] }),
  asciidoc: '= Guide\n\nRun *this* first.\n',
  rst: 'Guide\n=====\n\nRun **this** first.\n',
  mdx: "import X from './x'\n\n# Guide\n",
  csv: 'name,count\nalpha,1\n',
  org: '#+TITLE: Guide\n* Install\nRun /this/.\n',
  latex: '\\documentclass{article}\n\\begin{document}\n\\section{Guide}\nRun this.\n\\end{document}\n',
  confluence: '<p>Hi</p><ac:structured-macro ac:name="info"><ac:rich-text-body><p>Note.</p></ac:rich-text-body></ac:structured-macro>',
  wikitext: "= Guide =\n\nRun '''this''' first.\n",
  opml: '<?xml version="1.0"?><opml version="2.0"><head><title>Plan</title></head><body><outline text="One"/></body></opml>',
  docbook: '<?xml version="1.0"?><article xmlns="http://docbook.org/ns/docbook" version="5.0"><title>Guide</title><para>Run this.</para></article>',
  text: 'Guide\n=====\n\nRun this first.\n',
};
// How import's run() tells each file row before it reads anything; a file row added to the table needs one here.
const FILE_TESTS = { epub: isEpub, docx: isDocx, enex: isEnex, textbundle: isTextBundle, mhtml: isMhtml, feed: isFeed };
const textRows = INPUT_FORMATS.filter((row) => row.kind === 'text');
const sampleOf = (row) => SAMPLES[row.id] ?? (row.id === 'feed' ? FEED : 'x');

test('every importer exported from @portable-doc/text and packages/cli has a row', () => {
  const named = new Set(INPUT_FORMATS.flatMap((row) => row.importer));
  const fromText = Object.keys(text).filter((name) => /^(?:from|read)[A-Z]/.test(name) && typeof text[name] === 'function');
  const dir = path.dirname(new URL(import.meta.url).pathname);
  const fromCli = fs.readdirSync(dir).filter((f) => f.endsWith('-import.js')).flatMap((f) => [...fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/^export (?:async )?function (run[A-Z]\w*)/gm)].map((m) => m[1]));
  assert.ok(fromText.length > 10 && fromCli.length > 5);
  for (const name of [...fromText, ...fromCli, 'readNotebook', 'readCsv', 'notionDoc']) assert.ok(named.has(name), `${name} has no row in import-formats.js`);
  assert.equal(new Set(INPUT_FORMATS.map((row) => row.id)).size, INPUT_FORMATS.length, 'ids are unique');
  for (const row of textRows) assert.ok(SAMPLES[row.id], `${row.id} has a sample here`);
  for (const row of INPUT_FORMATS.filter((r) => r.kind === 'file')) assert.ok(FILE_TESTS[row.id], `${row.id}: import has no way to tell it`);
});

test('import takes every non-folder row by each of its endings', () => {
  for (const row of INPUT_FORMATS.filter((r) => r.kind !== 'folder')) {
    for (const end of row.ends) assert.equal(inputFormatOf(`doc.${end}`, sampleOf(row))?.id, row.id, `.${end} as ${row.id}`);
  }
  for (const row of textRows) {
    const out = importText(`doc.${row.ends[0]}`, SAMPLES[row.id], { images: 'doc' });
    assert.ok(out.doc && !out.failure, row.id);
    if (row.read) assert.deepEqual(out, row.read(SAMPLES[row.id]), `${row.id} reads as its row's reader`);
  }
  for (const [id, is] of Object.entries(FILE_TESTS)) {
    for (const end of INPUT_FORMATS.find((row) => row.id === id).ends.filter((e) => e !== 'xml')) assert.ok(is(`doc.${end}`), `.${end} as ${id}`);
  }
});

test('a .xml file goes to Confluence, DocBook or the feed import by its root, else Markdown', () => {
  const feed = path.join(tmp, 'blog.xml');
  fs.writeFileSync(feed, FEED);
  assert.ok(isFeed(feed));
  assert.equal(inputFormatOf('page.xml', SAMPLES.confluence).id, 'confluence');
  assert.equal(inputFormatOf('guide.XML', SAMPLES.docbook).id, 'docbook');
  assert.equal(inputFormatOf('blog.xml', FEED).id, 'feed');
  assert.equal(inputFormatOf('notes.xml', '# Notes\n'), undefined);
  assert.equal(importText('guide.xml', SAMPLES.docbook).doc.title, 'Guide');
  assert.deepEqual(importText('notes.xml', '# Notes\n'), importText('notes.md', '# Notes\n'));
});

test('convert takes every non-folder row, by --from and by its ending', async () => {
  const from = convertFormats();
  for (const row of INPUT_FORMATS) assert.equal(Object.hasOwn(from, row.id), row.kind !== 'folder', row.id);
  assert.ok(convertUsage.includes(`[--from ${Object.keys(from).join('|')}]`));
  for (const row of textRows) {
    const input = path.join(tmp, `${row.id}.${row.ends[0]}`);
    fs.writeFileSync(input, SAMPLES[row.id]);
    const io = { stdout: () => {}, stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
    assert.equal(await main(['convert', input, path.join(tmp, `${row.id}-out.md`)], io), 0, row.id);
  }
});

test('MCP import takes every text row by its names', () => {
  for (const row of textRows) {
    for (const name of Object.keys(row.mcp ?? { [row.id]: 0 })) {
      assert.ok(Object.hasOwn(FORMATS, name), name);
      const reply = handler({ text: SAMPLES[row.id], format: name });
      assert.deepEqual(reply.structuredContent.doc, importText(`doc.${FORMATS[name].ext}`, SAMPLES[row.id], { images: 'doc' }).doc, name);
    }
  }
  assert.deepEqual(FORMATS, mcpFormats());
});

test('the playground opens every browser-safe row and names the command for every other file row', () => {
  for (const row of INPUT_FORMATS.filter((r) => r.kind !== 'folder')) {
    for (const end of row.ends.filter((e) => e !== 'xml')) {
      const type = fileTypeOf(`doc.${end}`);
      assert.ok(type, `.${end}`);
      assert.equal(Boolean(type.read), Boolean(row.browser), `.${end} ${row.browser ? 'opens' : 'names the command'}`);
      if (!row.browser) assert.equal(type.cli, row.cli);
    }
  }
  for (const row of textRows.filter((r) => r.read)) {
    const made = fileTypeOf(`doc.${row.ends[0]}`).read(SAMPLES[row.id], `doc.${row.ends[0]}`);
    assert.equal(made.error, undefined, row.id);
    assert.equal(made.from, row.from);
  }
  assert.equal(fileTypeOf('doc.xml').read(SAMPLES.docbook, 'doc.xml').from, 'the DocBook');
});

test('a row added to the table appears in import, convert, MCP import and the playground', () => {
  const doc = { title: 'Troff', blocks: [{ type: 'divider' }] };
  const rows = [...INPUT_FORMATS, { id: 'troff', name: 'Troff', ends: ['roff'], kind: 'text', browser: true, importer: ['fromTroff'], read: () => ({ doc, notices: [] }), from: 'the troff' }];
  assert.deepEqual(importText('page.roff', '.TH X', {}, rows), { doc, notices: [] });
  assert.deepEqual(importText('page.roff', '.TH X').doc, importText('page.md', '.TH X').doc, 'not in the real table');
  assert.deepEqual(convertFormats(rows).troff, ['.roff']);
  assert.deepEqual(mcpFormats(rows).troff, { ext: 'roff' });
  const type = fileTypes(rows).find((t) => t.ends.includes('roff'));
  assert.equal(type.from, 'the troff');
  assert.equal(JSON.parse(type.read('.TH X', 'page.roff').text).title, 'Troff');
});
