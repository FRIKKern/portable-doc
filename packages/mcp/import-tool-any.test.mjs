// SPDX-License-Identifier: Apache-2.0
// The import tool gives, for each format, the doc and notices `portable-doc import <file> -o <stem>.json`
// writes, its images as { name, mime, data }, and never fetches. Every sample is synthetic.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-import-any-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// A 1x1 PNG.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const NOTEBOOK = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: ['# Sales\n', '\n', '![chart](img/chart.png)\n'] },
    { cell_type: 'code', metadata: {}, execution_count: 1, source: 'plot()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': PNG, 'text/plain': '<Figure>' } }] },
  ],
};

const SAMPLES = {
  markdown: ['sample.md', `---\ntitle: Plan\n---\n# Plan\n\n- [ ] draft\n\n![shot](data:image/png;base64,${PNG})\n\n![logo](img/logo.png)\n`],
  mdx: ['sample.mdx', "import Tabs from './tabs';\n\n# Guide\n\n<Admonition type=\"note\">Read this.</Admonition>\n\nSee <Widget /> and {props.count}.\n"],
  html: ['sample.html', '<html><head><title>Page</title></head><body><h1>Page</h1><p>Read <a href="next.html">next</a>.</p><script>x()</script></body></html>'],
  org: ['sample.org', '#+TITLE: Notes\n\n* TODO Write :work:\n- [X] outline\n- [ ] draft\n\n#+BEGIN_SRC js\nx()\n#+END_SRC\n'],
  csv: ['sales.csv', 'Region,Units\nNorth,12\nSouth\n'],
  tsv: ['sales.tsv', 'Region\tUnits\nNorth\t12\n'],
  notebook: ['report.ipynb', JSON.stringify(NOTEBOOK)],
};

const call = async (args) => (await callTool({}, 'import', args)).structuredContent;

/** What `portable-doc import <file> -o <stem>.json --json` writes: { doc, notices, images: [{ name, data }] }. */
async function cli(file, text) {
  const dir = fs.mkdtempSync(path.join(tmp, 'case-'));
  const input = path.join(dir, file);
  const out = path.join(dir, 'out', `${path.basename(file, path.extname(file))}.json`);
  fs.writeFileSync(input, text);
  fs.mkdirSync(path.dirname(out));
  let stdout = '';
  let stderr = '';
  const io = { stdout: (t) => void (stdout += t), stderr: (t) => void (stderr += t), readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['import', input, '-o', out, '--json'], io), 0, stderr);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  const images = fs.readdirSync(path.dirname(out), { recursive: true }).filter((f) => /\.(?:png|jpg)$/.test(f)).sort().map((f) => ({ name: f.split(path.sep).join('/'), data: fs.readFileSync(path.join(path.dirname(out), f)).toString('base64') }));
  return { doc, notices: JSON.parse(stdout).notices, images };
}

test('import is listed, local, takes text, format, name, ids and base_url, and says it never fetches', () => {
  const tool = TOOLS.find((t) => t.name === 'import');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['text', 'format']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['text', 'format', 'name', 'ids', 'base_url']);
  assert.deepEqual(tool.inputSchema.properties.format.enum, Object.keys(SAMPLES));
  assert.match(tool.description, /never fetches anything/);
  assert.ok(TOOLS.some((t) => t.name === 'import_markdown'), 'import_markdown stays');
});

for (const [format, [file, text]] of Object.entries(SAMPLES)) {
  test(`${format}: the same doc, notices and images as portable-doc import ${file} -o`, async () => {
    const got = await call({ text, format, name: file });
    const want = await cli(file, text);
    assert.deepEqual(got.doc, want.doc);
    assert.deepEqual(got.notices, want.notices);
    assert.deepEqual(got.images.map(({ name, data }) => ({ name, data })).sort((a, b) => (a.name < b.name ? -1 : 1)), want.images);
    assert.deepEqual(validate(got.doc), { ok: true });
    const ids = await call({ text, format, name: file, ids: true });
    assert.ok(ids.doc.blocks.every((b) => typeof b.id === 'string'), `${format}: ids`);
  });
}

test('a notebook with a PNG output returns it in images, the doc pointing at it; its JSON may be an object', async () => {
  const { doc, images } = await call({ text: NOTEBOOK, format: 'notebook', name: 'report.ipynb' });
  assert.deepEqual(images, [{ name: 'report-cell-2.png', mime: 'image/png', data: Buffer.from(PNG, 'base64').toString('base64') }]);
  assert.ok(JSON.stringify(doc.blocks).includes('"src":"report-cell-2.png"'));
  assert.deepEqual(await call({ text: JSON.stringify(NOTEBOOK), format: 'notebook', name: 'report.ipynb' }), await call({ text: NOTEBOOK, format: 'notebook', name: 'report.ipynb' }));
  assert.equal((await call({ text: NOTEBOOK, format: 'notebook' })).images[0].name, 'doc-cell-2.png');
});

test('a markdown data: image is returned in images and its block points at it', async () => {
  const { doc, images, notices } = await call({ text: SAMPLES.markdown[1], format: 'markdown' });
  assert.equal(images.length, 1);
  assert.match(images[0].name, /^doc-images\/[0-9a-f]{12}\.png$/);
  assert.equal(images[0].mime, 'image/png');
  assert.ok(JSON.stringify(doc.blocks).includes(`"src":"./${images[0].name}"`));
  assert.deepEqual(notices, []);
});

test('base_url makes a relative image and link full, and leaves the images the reply carries as named', async () => {
  const md = await call({ text: SAMPLES.markdown[1], format: 'markdown', base_url: 'https://example.org/docs/' });
  const blocks = JSON.stringify(md.doc.blocks);
  assert.ok(blocks.includes('"src":"https://example.org/docs/img/logo.png"'), blocks);
  assert.ok(blocks.includes(`"src":"./${md.images[0].name}"`), blocks);
  const nb = await call({ text: NOTEBOOK, format: 'notebook', name: 'report.ipynb', base_url: 'https://example.org/n/' });
  const cells = JSON.stringify(nb.doc.blocks);
  assert.ok(cells.includes('"src":"https://example.org/n/img/chart.png"'), cells);
  assert.ok(cells.includes('"src":"report-cell-2.png"'), cells);
  const html = await call({ text: SAMPLES.html[1], format: 'html', base_url: 'https://example.org/a/b' });
  assert.ok(JSON.stringify(html.doc.blocks).includes('"href":"https://example.org/a/next.html"'));
});

test('the tool never calls fetch, for any format, with or without base_url', async () => {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    calls.push(args);
    throw new Error('import must not fetch');
  };
  try {
    for (const [format, [name, text]] of Object.entries(SAMPLES)) {
      for (const extra of [{}, { base_url: 'https://example.org/' }]) assert.equal((await callTool({}, 'import', { text, format, name, ...extra })).isError, undefined, format);
    }
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(calls, []);
});

test('format docx, before its importer lands, is InvalidParams naming the formats import reads', async () => {
  for (const format of ['docx', 'Markdown', '', 3, null]) {
    await assert.rejects(callTool({}, 'import', { text: 'x', format }), (e) => {
      assert.equal(e.code, ErrorCode.InvalidParams, JSON.stringify(format));
      assert.match(e.message, /format must be one of markdown, mdx, html, org, csv, tsv, notebook/);
      return true;
    });
  }
});

test('a bad text, name, ids, base_url, notebook or argument is InvalidParams', async () => {
  const cases = [
    { format: 'markdown' },
    { text: 1, format: 'markdown' },
    { text: { a: 1 }, format: 'markdown' },
    { text: ['x'], format: 'notebook' },
    { text: 'not json', format: 'notebook' },
    { text: '{"nbformat":3,"cells":[]}', format: 'notebook' },
    { text: 'x', format: 'csv', name: 'a/b.csv' },
    { text: 'x', format: 'csv', name: '' },
    { text: 'x', format: 'markdown', ids: 'yes' },
    { text: 'x', format: 'markdown', base_url: 'img/' },
    { text: 'x', format: 'markdown', base_url: 'ftp://example.org/' },
    { text: 'x', format: 'markdown', whole_page: true },
  ];
  for (const args of cases) await assert.rejects(callTool({}, 'import', args), (e) => e.code === ErrorCode.InvalidParams, JSON.stringify(args));
});
