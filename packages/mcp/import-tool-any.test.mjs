// SPDX-License-Identifier: Apache-2.0
// The import tool gives, for text in each format it names, the doc and notices portable-doc import
// gives for the same file with -o, the images that import writes beside the doc, and fetches nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TEXT_READS } from '../cli/import-formats.js';
import { FORMATS } from './tools/import.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-import-any-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const notebook = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: ['# Sales report\n', '\n', 'See [the data](./data.csv).\n'] },
    { cell_type: 'code', metadata: {}, execution_count: 1, source: 'plot()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': PNG, 'text/plain': '<Figure>' } }] },
  ],
};

// One sample per format: these, written when the formats were one table; a format added since gives
// its own, its file's `sample` (packages/text/formats/<id>.js or packages/cli/import-formats/<id>.js).
const WRITTEN = {
  markdown: `---\ntitle: Notes\n---\n# Start\n\nSee [setup](./setup.md).\n\n![logo](./img/logo.png)\n\n![shot](data:image/png;base64,${PNG})\n`,
  html: '<html lang="en"><head><title>Page</title></head><body><nav>Menu</nav><article><h1>Hello</h1><p>Read <a href="./more.html">more</a>.</p><img src="./pic.png" alt="A pic"></article></body></html>',
  notebook: JSON.stringify(notebook),
  asciidoc: '= Guide\n\n== Install\n\nRun *this* first. See link:./setup.html[setup].\n\n* one\n* two\n',
  rst: 'Guide\n=====\n\nRun **this** first.\n\n.. note::\n\n   Mind the gap.\n\n- one\n- two\n',
  mdx: "import Tabs from './tabs'\n\n# Hello\n\n<Admonition type=\"note\">Mind it.</Admonition>\n\nValue {props.x} here.\n",
  csv: 'name,count\nalpha,1\nbeta,2\ngamma\n',
  tsv: 'name\tcount\nalpha\t1\n',
  org: '#+TITLE: Notes\n* Heading\n- [ ] task\nSome /italic/ text.\n',
  latex: '\\documentclass{article}\n\\title{Paper}\n\\begin{document}\n\\maketitle\n\\section{Intro}\nHello \\textbf{world}.\n\\end{document}\n',
  confluence: '<p>Hi</p><ac:structured-macro ac:name="info"><ac:rich-text-body><p>Note this.</p></ac:rich-text-body></ac:structured-macro>',
  wikitext: "= Guide =\n\nRun '''this''' first.\n\n* one\n* two\n",
  opml: '<?xml version="1.0"?>\n<opml version="2.0"><head><title>Plan</title></head><body><outline text="Start"><outline text="Pack water"/></outline></body></opml>\n',
  quarto: '---\ntitle: Report\n---\n\n## Intro\n\nSee [the data](./data.csv).\n',
  docbook: '<article xmlns="http://docbook.org/ns/docbook" version="5.0"><title>Guide</title><section><title>Install</title><para>Run it.</para></section></article>\n',
  text: 'Notes\n\nPack water before noon.\n',
  zim: 'Content-Type: text/x-zim-wiki\nWiki-Format: zim 0.6\n\n====== Notes ======\nPack **water** before noon. @trip\n',
  rtf: '{\\rtf1\\ansi {\\info{\\title Notes}}Pack {\\b water} before noon.\\par}',
  bibtex: '@book{knuth1984, author = {Donald E. Knuth}, title = {The {\\TeX}book}, publisher = {Addison-Wesley}, year = 1984}\n',
  bbcode: '[size=150][b]Notes[/b][/size]\n\nPack [i]water[/i] before [color=red]noon[/color].\n',
  jira: 'h1. Notes\n\nPack *water* before noon. {toc}\n',
  gemtext: '# Notes\n\nPack water before noon.\n=> https://example.com/water water\n',
  canvas: '{"nodes":[{"id":"a","type":"text","text":"Pack *water*","x":0,"y":0,"width":200,"height":60},{"id":"b","type":"file","file":"setup.md","x":0,"y":100,"width":200,"height":60}],"edges":[{"id":"e","fromNode":"a","toNode":"b","label":"then"}]}',
  typst: '#set document(title: "Notes")\n\nPack *water* before noon.\n',
  dita: '<topic id="n"><title>Notes</title><body><p>Pack <b>water</b> before noon.</p></body></topic>',
};
const SAMPLES = Object.fromEntries(TEXT_READS.map((row) => [row.id, WRITTEN[row.id] ?? row.sample]));

const call = (args) => callTool({}, 'import', args);

/** What portable-doc import <dir>/doc.<ext> -o <dir>/doc.json --json gives: { doc, notices, files: { name: base64 } }. */
async function cli(format) {
  const dir = fs.mkdtempSync(path.join(tmp, `${format}-`));
  const file = path.join(dir, `doc.${FORMATS[format].ext}`);
  fs.writeFileSync(file, SAMPLES[format]);
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['import', file, '-o', path.join(dir, 'doc.json'), '--json'], io), 0, format);
  const { notices } = JSON.parse(stdout);
  const doc = JSON.parse(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8'));
  const files = {};
  for (const name of fs.readdirSync(dir, { recursive: true }).sort()) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isFile() && !/^doc\.(?:json|[a-z0-9_]+)$/.test(name)) files[name.split(path.sep).join('/')] = fs.readFileSync(full).toString('base64');
  }
  return { doc, notices, files };
}

test('import is listed, local and read-only, takes text or data, format, name, ids and base_url, and lists each format', () => {
  const tool = TOOLS.find((t) => t.name === 'import');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['format']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['text', 'data', 'format', 'name', 'ids', 'base_url']);
  assert.deepEqual(tool.inputSchema.properties.format.enum.slice(0, Object.keys(FORMATS).length), Object.keys(FORMATS));
  assert.match(tool.description, /never fetches/);
  assert.deepEqual(Object.keys(SAMPLES), Object.keys(FORMATS));
  assert.deepEqual(Object.keys(SAMPLES).filter((format) => typeof SAMPLES[format] !== 'string'), [], 'a format file with no sample: give its format a `sample`, a short text of it');
});

for (const format of Object.keys(SAMPLES)) {
  test(`${format}: the same doc and notices as portable-doc import, and the images it writes`, async () => {
    const want = await cli(format);
    const reply = await call({ text: SAMPLES[format], format });
    assert.equal(reply.isError, undefined);
    const { doc, notices, images } = JSON.parse(reply.content[0].text);
    assert.deepEqual(doc, want.doc);
    assert.deepEqual(notices, want.notices);
    assert.deepEqual(Object.fromEntries(images.map((i) => [i.name, i.data])), want.files);
  });
}

test('ids: true gives the ids portable-doc import --ids gives', async () => {
  const reply = await call({ text: SAMPLES.asciidoc, format: 'asciidoc', ids: true });
  const { doc, notices } = reply.structuredContent;
  assert.ok(doc.blocks.every((b) => typeof b.id === 'string'));
  assert.ok(notices.some((n) => n.code === 'id_added'));
});

test('a notebook as an object with a PNG output gives it in images, under the name its image block points at', async () => {
  const reply = await call({ text: notebook, format: 'notebook', name: 'report' });
  const { doc, images } = reply.structuredContent;
  assert.deepEqual(images, [{ name: 'report-cell-2.png', mime: 'image/png', data: PNG }]);
  assert.equal(doc.blocks.at(-1).src, 'report-cell-2.png');
});

test('base_url makes a relative link and image full, keeps the images the import writes beside the doc, and nothing is fetched', async () => {
  const real = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = () => {
    fetched += 1;
    throw new Error('the import tool fetched');
  };
  try {
    const base_url = 'https://example.com/docs/';
    const md = (await call({ text: SAMPLES.markdown, format: 'markdown', base_url })).structuredContent;
    assert.ok(md.doc.blocks.some((b) => b.type === 'image' && b.src === 'https://example.com/docs/img/logo.png'), JSON.stringify(md.doc.blocks));
    assert.ok(md.doc.blocks.some((b) => b.type === 'image' && /^\.\/doc-images\/[0-9a-f]{12}\.png$/.test(b.src)));
    assert.equal(md.images.length, 1);
    assert.match(JSON.stringify(md.doc), /https:\/\/example\.com\/docs\/setup\.md/);
    const nb = (await call({ text: notebook, format: 'notebook', base_url })).structuredContent;
    assert.equal(nb.doc.blocks.at(-1).src, 'doc-cell-2.png');
    assert.match(JSON.stringify(nb.doc), /https:\/\/example\.com\/docs\/data\.csv/);
    for (const format of Object.keys(SAMPLES)) await call({ text: SAMPLES[format], format, base_url });
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(fetched, 0);
});

test('text with a binary format, such as docx, is InvalidParams naming the text formats', async () => {
  await assert.rejects(call({ text: 'x', format: 'docx' }), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams);
    assert.match(e.message, /docx/);
    for (const name of Object.keys(FORMATS)) assert.ok(e.message.includes(name), name);
    return true;
  });
});

test('text that is not a string, a bad base_url and a bad name are InvalidParams', async () => {
  for (const args of [{ text: {}, format: 'markdown' }, { text: '# a', format: 'markdown', base_url: 'file:///etc' }, { text: '# a', format: 'markdown', name: '../x' }, { text: 'not json', format: 'notebook' }]) {
    await assert.rejects(call(args), (e) => e.code === ErrorCode.InvalidParams, JSON.stringify(args));
  }
});
