// SPDX-License-Identifier: Apache-2.0
// The import tool reads every format portable-doc import reads, giving the doc and notices the
// command gives for the same file (written with -o), its images as the files it would write, and
// never fetches. Samples are synthetic.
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

// A PNG's signature and IHDR, enough for image-size.js to read its width and height.
function png(width, height) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b.toString('base64');
}

const NOTEBOOK = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { language: 'python' } },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: ['# Tides\n', '\n', 'See ![chart](./img/chart.png).'] },
    { cell_type: 'code', metadata: {}, execution_count: 1, source: ['plot()'], outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': png(3, 4), 'text/plain': ['<Figure>'] } }] },
  ],
};

const SAMPLES = {
  markdown: `---\ntitle: Plan\n---\n# Steps\n\n- [ ] draft\n\n![shot](data:image/png;base64,${png(2, 3)})\n\n[next](../next.md)\n\n\`\`\`portabledoc\nnot json\n\`\`\`\n`,
  mdx: "import X from './x'\n\n# Guide\n\n<Note>Read {props.name} first.</Note>\n\n[setup](./setup.mdx)\n",
  html: '<html><head><title>Page</title></head><body><nav>Menu</nav><main><h1>Hello</h1><p>Read <a href="./more.html">more</a>.</p><img src="img/a.png" alt="A"></main></body></html>',
  notebook: JSON.stringify(NOTEBOOK),
  org: '#+TITLE: Notes\n* Tasks\n- [X] done\n#+INCLUDE: "other.org"\n[[./a.org][a]]\n',
  latex: '\\title{Waves}\n\\begin{document}\n\\section{Intro}\nSee \\href{./b.html}{b} and \\unknowncmd{x}.\n\\end{document}\n',
  csv: 'name,count\nalpha,1\nbeta\n',
  tsv: 'name\tcount\nalpha\t1\n',
};

/** What portable-doc import <stem>.<ext> -o <stem>.json --json gives: { doc, notices, files }, files the images it wrote. */
async function cli(format, text, ids = false) {
  const dir = fs.mkdtempSync(path.join(tmp, `${format}-`));
  const file = path.join(dir, `report.${FORMATS[format].ext}`);
  const out = path.join(dir, 'report.json');
  fs.writeFileSync(file, text);
  let stdout = '';
  let stderr = '';
  const io = { stdout: (t) => void (stdout += t), stderr: (t) => void (stderr += t), readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['import', file, '-o', out, '--json', ...(ids ? ['--ids'] : [])], io), 0, stderr);
  const files = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => /\.(?:png|jpg|gif|webp)$/.test(f)).map((f) => f.split(path.sep).join('/')).sort();
  const data = Object.fromEntries(files.map((f) => [f, fs.readFileSync(path.join(dir, f)).toString('base64')]));
  return { doc: JSON.parse(fs.readFileSync(out, 'utf8')), notices: JSON.parse(stdout).notices, data };
}

// The reply's text, as a client reads it.
const call = async (args) => JSON.parse((await callTool({}, 'import', args)).content[0].text);

test('import is listed, local, takes text and format, names every format and says it never fetches', () => {
  const tool = TOOLS.find((t) => t.name === 'import');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['text', 'format']);
  assert.deepEqual(tool.inputSchema.properties.format.enum, Object.keys(FORMATS));
  assert.match(tool.description, /never fetches anything/);
  assert.deepEqual(Object.keys(SAMPLES).sort(), Object.keys(FORMATS).sort(), 'a sample for every format');
});

for (const [format, text] of Object.entries(SAMPLES)) {
  test(`${format}: the same doc and notices as portable-doc import of the same file, with and without ids`, async () => {
    for (const ids of [false, true]) {
      const want = await cli(format, text, ids);
      const got = await call({ text, format, name: `report.${FORMATS[format].ext}`, ...(ids ? { ids } : {}) });
      assert.deepEqual(got.doc, want.doc);
      assert.deepEqual(got.notices, want.notices);
      assert.deepEqual(Object.fromEntries(got.images.map((i) => [i.name, i.data])), want.data);
      assert.deepEqual(validate(got.doc), { ok: true });
    }
  });
}

test('a notebook with a PNG output returns it in images, as an object too, the doc pointing at its name', async () => {
  for (const text of [SAMPLES.notebook, NOTEBOOK]) {
    const { doc, images } = await call({ text, format: 'notebook', name: 'tides.ipynb' });
    assert.deepEqual(images, [{ name: 'tides-cell-2.png', mime: 'image/png', data: png(3, 4) }]);
    assert.ok(JSON.stringify(doc.blocks).includes('"src":"tides-cell-2.png"'));
  }
  const pasted = await call({ text: SAMPLES.markdown, format: 'markdown' });
  assert.equal(pasted.images.length, 1);
  assert.match(pasted.images[0].name, /^doc-images\/[0-9a-f]{12}\.png$/);
  assert.equal(pasted.images[0].mime, 'image/png');
});

test('base_url makes a relative image and link full in the result only', async () => {
  const { doc } = await call({ text: SAMPLES.html, format: 'html', base_url: 'https://example.org/a/' });
  const json = JSON.stringify(doc.blocks);
  assert.ok(json.includes('"src":"https://example.org/a/img/a.png"'), json);
  assert.ok(json.includes('"href":"https://example.org/a/more.html"'), json);
  const nb = await call({ text: SAMPLES.notebook, format: 'notebook', base_url: 'https://example.org/n/' });
  assert.ok(JSON.stringify(nb.doc.blocks).includes('"src":"https://example.org/n/doc-cell-2.png"'));
  assert.deepEqual(nb.images.map((i) => i.name), ['doc-cell-2.png']);
});

test('a stubbed fetch that throws is never called, for any format', async () => {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    calls.push(args);
    throw new Error('import must not fetch');
  };
  try {
    for (const [format, text] of Object.entries(SAMPLES)) {
      const reply = await callTool({}, 'import', { text, format, base_url: 'https://example.org/' });
      assert.equal(reply.isError, undefined, format);
    }
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(calls, []);
});

test('format docx, before its importer lands, is InvalidParams naming the formats; so are bad text, name, ids and base_url', async () => {
  await assert.rejects(callTool({}, 'import', { text: 'x', format: 'docx' }), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams);
    for (const name of Object.keys(FORMATS)) assert.ok(e.message.includes(name), e.message);
    assert.match(e.message, /"docx"/);
    return true;
  });
  for (const args of [{ text: 'x' }, { format: 'markdown' }, { text: 1, format: 'markdown' }, { text: {}, format: 'markdown' }, { text: 'not json', format: 'notebook' }, { text: 'x', format: 'markdown', name: '../a.md' }, { text: 'x', format: 'markdown', ids: 'yes' }, { text: 'x', format: 'markdown', base_url: 'img/' }, { text: 'x', format: 'markdown', base_url: 'ftp://example.org/' }, { text: 'x', format: 'markdown', url: 'https://example.org/' }]) {
    await assert.rejects(callTool({}, 'import', args), (e) => e.code === ErrorCode.InvalidParams, JSON.stringify(args));
  }
});
