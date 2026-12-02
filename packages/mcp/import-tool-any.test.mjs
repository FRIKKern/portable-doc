// SPDX-License-Identifier: Apache-2.0
// import_any gives, for each format, the doc and notices `portable-doc import doc.<ext> -o doc.json`
// writes, and the image files it writes beside the doc; it never fetches.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { FORMATS } from './tools/import_any.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-import-any-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// A PNG's signature and IHDR, as image-size.js reads them.
function png(width, height) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b.toString('base64');
}
const PNG = png(2, 3);

const notebook = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: ['# Sales report\n', '\n', 'See [the data](data/sales.csv).\n'] },
    { cell_type: 'code', metadata: {}, execution_count: 1, source: 'plot()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': PNG, 'text/plain': '<Figure>' } }] },
  ],
};

// One synthetic sample per format, each something its importer keeps or notices.
const SAMPLES = {
  markdown: `---\ntitle: Plan\n---\n# Steps\n\n![logo](img/logo.png)\n\n![shot](data:image/png;base64,${PNG})\n\n\`\`\`portabledoc\nnot json\n\`\`\`\n`,
  mdx: "import Tabs from '@theme/Tabs';\n\n# Setup\n\n<Widget size={3}>Hello</Widget>\n\nThe sum is {1 + 2}.\n",
  html: '<!DOCTYPE html>\n<html lang="en"><head><title>Plan</title></head><body><nav>Home</nav><main><h2>Steps</h2><p>Read <a href="../next.html">next</a></p><img src="./img/plan.png" alt="The plan"></main></body></html>\n',
  notebook: JSON.stringify(notebook),
  asciidoc: '= Field guide\n\n== Tides\n\nThe *high* tide comes at noon.\n\n* one\n* two\n',
  org: '#+TITLE: Notes\n* Heading\n- [X] done\n- [ ] open\n',
  latex: '\\documentclass{article}\n\\title{Tides}\n\\begin{document}\n\\section{Noon}\nHigh \\emph{tide}.\n\\end{document}\n',
  confluence: '<h1>Plan</h1><ac:structured-macro ac:name="info"><ac:rich-text-body><p>Read first.</p></ac:rich-text-body></ac:structured-macro>\n',
  csv: 'fruit,count\napple,3\npear,5,extra\n',
  tsv: 'fruit\tcount\napple\t3\n',
};

const call = (args) => callTool({}, 'import_any', args);
const reply = async (args) => {
  const r = await call(args);
  assert.equal(r.isError, undefined);
  return JSON.parse(r.content[0].text);
};

/** What `portable-doc import doc.<ext> -o doc.json --json` writes: { doc, notices, files: { name: bytes } }. */
async function cli(format, text) {
  const dir = fs.mkdtempSync(path.join(tmp, `${format}-`));
  const input = path.join(dir, `doc.${FORMATS[format].ext}`);
  const output = path.join(dir, 'doc.json');
  fs.writeFileSync(input, text);
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['import', input, '-o', output, '--json'], io), 0, format);
  const doc = JSON.parse(fs.readFileSync(output, 'utf8'));
  const files = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (p !== input && p !== output) files[path.relative(dir, p).split(path.sep).join('/')] = fs.readFileSync(p);
    }
  };
  walk(dir);
  return { doc, notices: JSON.parse(stdout).notices, files };
}

test('import_any is listed, local, read-only and idempotent, takes text, format, name, ids and base_url, and says it never fetches', () => {
  const tool = TOOLS.find((t) => t.name === 'import_any');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['text', 'format']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['text', 'format', 'name', 'ids', 'base_url']);
  assert.deepEqual(tool.inputSchema.properties.format.enum, Object.keys(FORMATS));
  assert.match(tool.description, /never fetches anything/);
});

test('each format gives the doc, notices and image files portable-doc import writes for the same file', async () => {
  assert.deepEqual(Object.keys(SAMPLES), Object.keys(FORMATS), 'one sample per format');
  for (const [format, text] of Object.entries(SAMPLES)) {
    const got = await reply({ text, format });
    const want = await cli(format, text);
    assert.deepEqual(got.doc, want.doc, format);
    assert.deepEqual(got.notices, want.notices, format);
    assert.deepEqual(Object.fromEntries(got.images.map((i) => [i.name, Buffer.from(i.data, 'base64')])), want.files, format);
  }
});

test('a notebook, as text or object, gives its PNG output in images', async () => {
  for (const text of [SAMPLES.notebook, notebook]) {
    const { doc, images } = await reply({ text, format: 'notebook', name: 'report' });
    assert.equal(doc.blocks.at(-1).src, 'report-cell-2.png');
    assert.deepEqual(images, [{ name: 'report-cell-2.png', mime: 'image/png', data: PNG }]);
  }
});

test('a data: image is sent as the file import -o writes', async () => {
  const { doc, images } = await reply({ text: SAMPLES.markdown, format: 'markdown' });
  const image = doc.blocks.find((b) => b.type === 'image' && b.src.startsWith('./doc-images/'));
  assert.ok(image);
  assert.deepEqual(images, [{ name: image.src.slice(2), mime: 'image/png', data: PNG }]);
});

test('base_url makes relative links and images full, but not the image files the import names', async () => {
  const md = await reply({ text: SAMPLES.markdown, format: 'markdown', base_url: 'https://example.org/docs/' });
  const srcs = md.doc.blocks.filter((b) => b.type === 'image').map((b) => b.src);
  assert.ok(srcs.includes('https://example.org/docs/img/logo.png'), srcs.join(' '));
  assert.ok(srcs.some((s) => s.startsWith('./doc-images/')), srcs.join(' '));
  const html = await reply({ text: SAMPLES.html, format: 'html', base_url: 'https://example.org/a/b/' });
  assert.match(JSON.stringify(html.doc), /"https:\/\/example\.org\/a\/next\.html"/);
  assert.match(JSON.stringify(html.doc), /"https:\/\/example\.org\/a\/b\/img\/plan\.png"/);
  const nb = await reply({ text: notebook, format: 'notebook', base_url: 'https://example.org/' });
  assert.equal(nb.doc.blocks.at(-1).src, 'doc-cell-2.png');
  assert.match(JSON.stringify(nb.doc), /"https:\/\/example\.org\/data\/sales\.csv"/);
});

test('the tool never calls fetch, for any format or base_url', async () => {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    throw new Error('import_any must not fetch');
  };
  try {
    for (const [format, text] of Object.entries(SAMPLES)) await reply({ text, format, base_url: 'https://example.org/' });
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(calls, 0);
});

test('an unknown format, a bad base_url, name or text is InvalidParams; the format refusal names every format', async () => {
  const refused = async (args, message) =>
    assert.rejects(call(args), (e) => {
      assert.equal(e.code, ErrorCode.InvalidParams);
      assert.match(e.message, message);
      return true;
    });
  await refused({ text: 'x', format: 'docx' }, new RegExp(`format must be one of ${Object.keys(FORMATS).join(', ')}`));
  await refused({ text: 'x', format: '__proto__' }, /format must be one of/);
  await refused({ text: 'x', format: 'markdown', base_url: 'ftp://example.org/' }, /base_url must be an absolute http or https address/);
  await refused({ text: 'x', format: 'markdown', name: '../up' }, /name must be a file name start/);
  await refused({ text: { a: 1 }, format: 'markdown' }, /text must be a string/);
  await refused({ text: '{"nbformat": 3, "cells": []}', format: 'notebook' }, /nbformat 3, needs 4 or later/);
});
