// SPDX-License-Identifier: Apache-2.0
// The import tool reads every text format portable-doc import reads, from text an agent already
// holds: for each, the same doc and notices the command writes and prints for that file, the
// images it writes beside the doc given back, and nothing fetched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';
import { FORMATS } from './tools/import.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-mcp-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// A 1x1 PNG.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const NOTEBOOK = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', language: 'python' } },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: '# Report\n\nSee [the data](data/a.csv).' },
    { cell_type: 'code', metadata: {}, execution_count: 1, source: 'print(1)', outputs: [{ output_type: 'stream', name: 'stdout', text: '1\n' }] },
    { cell_type: 'code', metadata: {}, execution_count: 2, source: 'plot()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': PNG, 'text/plain': '<Figure>' } }] },
  ],
};

// One sample per format the tool reads, each with something the import keeps or changes.
const SAMPLES = {
  markdown: ['---', 'title: Plan', 'owner: Ada', '---', '# Plan', '', '![logo](img/logo.png)', '', `![shot](data:image/png;base64,${PNG})`, '', '```portabledoc', 'not json', '```', ''].join('\n'),
  mdx: ["import Tabs from '@theme/Tabs';", '', '# Guide', '', '<Admonition type="note">Read this.</Admonition>', '', 'Sum: {1 + 1}', '', '<Widget />', ''].join('\n'),
  html: '<html lang="en"><head><title>Page</title></head><body><nav><a href="/">Home</a></nav><article><h1>Page</h1><p>Read <a href="next.html">next</a>.</p><img src="pic.png" alt="pic"><script>x()</script></article></body></html>',
  notebook: JSON.stringify(NOTEBOOK),
  csv: 'name,count\nalpha,1\nbeta,2\ngamma\n',
  tsv: 'name\tcount\nalpha\t1\n',
  org: '#+TITLE: Notes\n#+AUTHOR: Ada\n\n* Tasks\n- [ ] draft\n- [X] review\n\n#+BEGIN_SRC js\nx()\n#+END_SRC\n',
  latex: '\\documentclass{article}\n\\title{Paper}\n\\begin{document}\n\\maketitle\n\\section{Intro}\nHello \\textbf{world} \\unknown{x}.\n\\end{document}\n',
};

/** portable-doc import <name><ext> -o <name>.json --json, run in process: { doc, notices, files }. */
async function cli(format, text, name = 'doc', ids = false) {
  const dir = fs.mkdtempSync(path.join(tmp, `${format}-`));
  const file = path.join(dir, `${name}${FORMATS[format].ext}`);
  const out = path.join(dir, 'out', `${name}.json`);
  fs.mkdirSync(path.dirname(out));
  fs.writeFileSync(file, text);
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['import', file, '-o', out, '--json', ...(ids ? ['--ids'] : [])], io), 0, `${format}: ${stdout}`);
  const files = fs.readdirSync(path.dirname(out), { recursive: true }).filter((f) => f !== `${name}.json` && fs.statSync(path.join(path.dirname(out), f)).isFile());
  const read = (f) => fs.readFileSync(path.join(path.dirname(out), f)).toString('base64');
  return { doc: JSON.parse(fs.readFileSync(out, 'utf8')), notices: JSON.parse(stdout).notices, files: Object.fromEntries(files.map((f) => [f.split(path.sep).join('/'), read(f)])) };
}

const tool = async (args) => JSON.parse((await callTool({}, 'import', args)).content[0].text);

test('import is listed, local, and takes text and format, its formats those of one table', () => {
  const t = TOOLS.find((x) => x.name === 'import');
  assert.ok(t);
  assert.deepEqual(t.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(t.inputSchema.required, ['text', 'format']);
  assert.deepEqual(t.inputSchema.properties.format.enum, Object.keys(FORMATS));
  assert.match(t.description, /never fetches/);
  for (const format of Object.keys(SAMPLES)) assert.ok(Object.hasOwn(FORMATS, format), format);
  assert.deepEqual(Object.keys(FORMATS).sort(), Object.keys(SAMPLES).sort(), 'each format has a sample here');
});

for (const [format, text] of Object.entries(SAMPLES)) {
  test(`${format}: the same doc and notices as portable-doc import of the file, its images given back`, async () => {
    for (const ids of [false, true]) {
      const want = await cli(format, text, 'report', ids);
      const got = await tool({ text, format, name: 'report', ids });
      assert.deepEqual(got.doc, want.doc, `${format} ids ${ids}`);
      assert.deepEqual(got.notices, want.notices, `${format} ids ${ids}`);
      assert.deepEqual(Object.fromEntries((got.images ?? []).map((i) => [i.name, i.data])), want.files, `${format} ids ${ids}`);
      assert.equal(got.images_left_out, undefined);
    }
  });
}

test('a notebook with a PNG output gives it in images, named as the doc names it; the notebook may be an object', async () => {
  for (const text of [SAMPLES.notebook, NOTEBOOK]) {
    const { doc, images } = await tool({ text, format: 'notebook' });
    assert.deepEqual(validate(doc), { ok: true });
    assert.deepEqual(images, [{ name: 'doc-cell-3.png', mime: 'image/png', data: PNG }]);
    assert.ok(doc.blocks.some((b) => b.type === 'image' && b.src === 'doc-cell-3.png'));
  }
  await assert.rejects(callTool({}, 'import', { text: 'not json', format: 'notebook' }), (e) => e.code === ErrorCode.InvalidParams && /not JSON/.test(e.message));
  await assert.rejects(callTool({}, 'import', { text: { cells: [] }, format: 'markdown' }), (e) => e.code === ErrorCode.InvalidParams && /text must be a string/.test(e.message));
});

test('base_url makes a relative link and image full, in the result only; the images written beside the doc keep their names', async () => {
  const base = 'https://example.com/docs/guide/';
  const md = await tool({ text: SAMPLES.markdown, format: 'markdown', base_url: base });
  const logo = md.doc.blocks.find((b) => b.type === 'image' && b.alt === 'logo');
  assert.equal(logo.src, 'https://example.com/docs/guide/img/logo.png');
  const shot = md.doc.blocks.find((b) => b.type === 'image' && b.alt === 'shot');
  assert.match(shot.src, /^\.\/doc-images\/[0-9a-f]{12}\.png$/);
  assert.deepEqual(md.images.map((i) => `./${i.name}`), [shot.src]);
  const html = await tool({ text: SAMPLES.html, format: 'html', base_url: base });
  assert.match(JSON.stringify(html.doc), /"https:\/\/example\.com\/docs\/guide\/next\.html"/);
  assert.match(JSON.stringify(html.doc), /"https:\/\/example\.com\/docs\/guide\/pic\.png"/);
  const nb = await tool({ text: SAMPLES.notebook, format: 'notebook', base_url: base });
  assert.ok(nb.doc.blocks.some((b) => b.type === 'image' && b.src === 'doc-cell-3.png'));
  assert.match(JSON.stringify(nb.doc), /"https:\/\/example\.com\/docs\/guide\/data\/a\.csv"/);
  for (const bad of ['docs/', 'ftp://example.com/', 'javascript:alert(1)', 5]) {
    await assert.rejects(callTool({}, 'import', { text: '# x', format: 'markdown', base_url: bad }), (e) => e.code === ErrorCode.InvalidParams && /base_url/.test(e.message));
  }
});

test('nothing is fetched: a stubbed fetch that throws is never called, base_url or not', async () => {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw new Error('the import tool fetched');
  };
  try {
    for (const [format, text] of Object.entries(SAMPLES)) {
      await tool({ text, format });
      await tool({ text, format, base_url: 'https://example.com/' });
    }
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(calls, 0);
});

test('a format with no importer here (docx, a binary file) or none at all is InvalidParams naming the formats', async () => {
  for (const format of ['docx', 'pdf', 'Markdown', '', 5, undefined]) {
    const args = format === undefined ? { text: '# x' } : { text: '# x', format };
    await assert.rejects(callTool({}, 'import', args), (e) => {
      assert.equal(e.code, ErrorCode.InvalidParams, String(format));
      if (format !== undefined) assert.match(e.message, new RegExp(`format must be one of ${Object.keys(FORMATS).join(', ')}`));
      return true;
    });
  }
  await assert.rejects(callTool({}, 'import', { text: '# x', format: 'markdown', name: '../up' }), (e) => e.code === ErrorCode.InvalidParams && /name/.test(e.message));
  await assert.rejects(callTool({}, 'import', { text: '# x', format: 'markdown', ids: 'yes' }), (e) => e.code === ErrorCode.InvalidParams && /ids/.test(e.message));
});
