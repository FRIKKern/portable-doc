// SPDX-License-Identifier: Apache-2.0
// The import tool reads every text format portable-doc import reads, from one table: each gives the
// doc and notices the CLI prints for the same file, images come back as base64, base_url makes
// relative addresses full, and nothing is ever fetched.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { readNotebook } from '../cli/notebook-import.js';
import { FORMATS } from './tools/import.js';
import { TOOLS, callTool } from './tools.js';

const bin = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-mcp-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const notebook = (outputs = []) =>
  JSON.stringify({
    nbformat: 4,
    nbformat_minor: 5,
    metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } },
    cells: [
      { cell_type: 'markdown', metadata: {}, source: ['# Report\n', '\n', 'Some *notes*.\n'] },
      { cell_type: 'code', metadata: {}, execution_count: 1, source: 'print("hi")', outputs: [{ output_type: 'stream', name: 'stdout', text: ['hi\n'] }, ...outputs] },
    ],
  });

// One sample per format of the table; a format with no sample fails, so a new row brings its own.
const SAMPLES = {
  markdown: '---\ntitle: Notes\n---\n# Hello\n\nSome *text* and [a link](./b.md).\n\n```portabledoc\nnot json\n```\n',
  html: '<html lang="en"><head><title>Page</title></head><body><nav>Menu</nav><article><h1>Hi</h1><p>Text and <a href="/x">a link</a>.</p></article><script>x()</script></body></html>',
  notebook: notebook(),
  mdx: "import Note from './note'\n\n# Title\n\n<Note>Read this.</Note>\n\nA {props.value} here.\n",
  csv: 'name,count\napples,3\npears\n',
  tsv: 'name\tcount\napples\t3\n',
  org: '#+TITLE: Org notes\n* Heading\nSome /text/ here.\n- [ ] a task\n',
  latex: '\\title{A paper}\n\\begin{document}\n\\section{Start}\nHello \\emph{world}.\n\\unknown{x}\n\\end{document}\n',
  confluence: '<ac:structured-macro ac:name="info"><ac:rich-text-body><p>Heads up</p></ac:rich-text-body></ac:structured-macro><p>Text</p>',
};

const call = (args) => callTool({}, 'import', args);
const plain = (v) => JSON.parse(JSON.stringify(v));

/** What portable-doc import --json prints for `text` written to doc.<ext>: { doc, notices }. */
function cli(format, text) {
  const file = path.join(tmp, `doc.${FORMATS[format].ext}`);
  fs.writeFileSync(file, text);
  const out = spawnSync(process.execPath, [bin, 'import', file, '--json'], { encoding: 'utf8' });
  assert.equal(out.status, 0, `${format}: ${out.stderr}`);
  const { doc, notices } = JSON.parse(out.stdout);
  return { doc, notices };
}

test('import is listed, local, and takes text, format, name, ids and base_url; its format enum is the table', () => {
  const tool = TOOLS.find((t) => t.name === 'import');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['text', 'format']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['text', 'format', 'name', 'ids', 'base_url']);
  assert.deepEqual(tool.inputSchema.properties.format.enum, Object.keys(FORMATS));
  assert.match(tool.description, /never fetches/);
  assert.ok(TOOLS.some((t) => t.name === 'import_markdown'), 'import_markdown stays');
});

test('every format of the table has a sample here', () => {
  assert.deepEqual(Object.keys(SAMPLES).sort(), Object.keys(FORMATS).sort());
});

for (const format of Object.keys(FORMATS)) {
  test(`${format}: the same doc and notices as portable-doc import of the same file`, async () => {
    const reply = await call({ text: SAMPLES[format], format });
    assert.equal(reply.isError, undefined);
    const { doc, notices, images } = reply.structuredContent;
    assert.ok(doc.blocks.length > 0, `${format} gives blocks`);
    assert.deepEqual(plain({ doc, notices }), cli(format, SAMPLES[format]));
    assert.deepEqual(images, []);
  });
}

test('ids: true gives the doc import --ids gives', async () => {
  const file = path.join(tmp, 'ids.md');
  fs.writeFileSync(file, SAMPLES.markdown);
  const out = JSON.parse(spawnSync(process.execPath, [bin, 'import', file, '--json', '--ids'], { encoding: 'utf8' }).stdout);
  const { doc, notices } = (await call({ text: SAMPLES.markdown, format: 'markdown', ids: true })).structuredContent;
  assert.deepEqual(plain({ doc, notices }), { doc: out.doc, notices: out.notices });
});

test('a notebook as an object with a PNG output returns it in images, under the name its image block points at', async () => {
  const text = notebook([{ output_type: 'display_data', metadata: {}, data: { 'image/png': PNG, 'text/plain': '<Figure>' } }]);
  const reply = await call({ text: JSON.parse(text), format: 'notebook', name: 'report' });
  const { doc, notices, images } = reply.structuredContent;
  const want = readNotebook(text, { images: 'report' });
  assert.deepEqual(plain(doc), plain(want.doc));
  assert.deepEqual(plain(notices), plain(want.notices));
  assert.equal(images.length, 1);
  assert.deepEqual(images[0], { name: want.images[0].name, mime: 'image/png', data: PNG });
  assert.match(images[0].name, /^report-cell-\d+\.png$/);
  assert.ok(JSON.stringify(doc).includes(images[0].name));
});

test('a data: image in Markdown comes back in images, the doc pointing at the file import -o writes', async () => {
  const { doc, images } = (await call({ text: `![dot](data:image/png;base64,${PNG})\n`, format: 'markdown', name: 'notes' })).structuredContent;
  assert.equal(images.length, 1);
  assert.match(images[0].name, /^notes-images\/[0-9a-f]{12}\.png$/);
  assert.equal(images[0].mime, 'image/png');
  assert.equal(Buffer.from(images[0].data, 'base64').toString('base64'), PNG);
  assert.equal(JSON.stringify(doc).includes('data:image'), false);
  assert.ok(JSON.stringify(doc).includes(`./${images[0].name}`));
});

test('base_url makes a relative image and link full, and leaves the image files the import names alone', async () => {
  const { doc } = (await call({ text: '![logo](images/logo.png)\n\nSee [setup](./setup.md) and [top](#top).\n', format: 'markdown', base_url: 'https://example.com/docs/' })).structuredContent;
  const text = JSON.stringify(doc);
  assert.ok(text.includes('"https://example.com/docs/images/logo.png"'), text);
  assert.ok(text.includes('"https://example.com/docs/setup.md"'), text);
  assert.ok(text.includes('"#top"'), text);
  const html = (await call({ text: '<article><p><img src="a.png" alt="a"> <a href="/b">b</a></p></article>', format: 'html', base_url: 'https://example.com/x/' })).structuredContent.doc;
  assert.ok(JSON.stringify(html).includes('"https://example.com/x/a.png"'));
  assert.ok(JSON.stringify(html).includes('"https://example.com/b"'));
  const nb = notebook([{ output_type: 'display_data', metadata: {}, data: { 'image/png': PNG } }]);
  const out = (await call({ text: nb, format: 'notebook', name: 'report', base_url: 'https://example.com/' })).structuredContent;
  assert.ok(JSON.stringify(out.doc).includes(`"${out.images[0].name}"`), 'the notebook image stays a file beside the doc');
});

test('a stubbed fetch that throws is never called, for any format, with base_url', async () => {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = () => {
    calls += 1;
    throw new Error('the import tool fetched');
  };
  try {
    for (const format of Object.keys(FORMATS)) {
      const reply = await call({ text: SAMPLES[format], format, base_url: 'https://example.com/' });
      assert.equal(reply.isError, undefined, format);
    }
    await call({ text: '![a](https://example.com/a.png)\n<img src="https://example.com/b.png">\n', format: 'markdown', base_url: 'https://example.com/' });
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(calls, 0);
});

const refused = async (args, message) => {
  await assert.rejects(call(args), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams);
    assert.match(e.message, message);
    return true;
  });
};

test('a format with no importer here (docx) is InvalidParams naming the formats; bad arguments are refused', async () => {
  const names = Object.keys(FORMATS).join(', ');
  await refused({ text: 'x', format: 'docx' }, new RegExp(`format must be one of ${names}, not "docx"`));
  await refused({ text: 'x', format: 'toString' }, /format must be one of/);
  await refused({ text: { a: 1 }, format: 'markdown' }, /text must be a string/);
  await refused({ text: 5, format: 'notebook' }, /notebook JSON as an object, or its text/);
  await refused({ text: 'not json', format: 'notebook' }, /./);
  await refused({ text: 'x', format: 'markdown', ids: 'yes' }, /ids must be true or false/);
  await refused({ text: 'x', format: 'markdown', base_url: 'file:///etc/' }, /base_url must be an absolute http or https address/);
  await refused({ text: 'x', format: 'markdown', name: '../up' }, /name must be a file name start/);
  await refused({ text: 'x', format: 'markdown', url: 'https://example.com/' }, /import takes no argument "url"/);
});
