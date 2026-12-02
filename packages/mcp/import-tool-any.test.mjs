// SPDX-License-Identifier: Apache-2.0
// The import tool: text in each format portable-doc import reads gives the doc and notices
// `portable-doc import <file> -o doc.json` gives, the pictures it writes come back as images,
// base_url makes relative addresses full, and nothing is fetched. All fixtures are synthetic.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';
import { FORMATS } from './tools/import.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const notebook = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: ['# Sales report\n', '\n', 'See [the notes](notes.md).\n'] },
    { cell_type: 'code', metadata: {}, execution_count: 1, source: 'plot()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': PNG, 'text/plain': '<Figure>' } }] },
  ],
};
const SAMPLES = {
  markdown: { file: 'note.md', text: `---\ntitle: Plan\nowner: writer\n---\n# Steps\n\n- draft\n- review\n\n![logo](img/logo.png)\n\n![dot](data:image/png;base64,${PNG})\n\n\`\`\`portabledoc\nnot json\n\`\`\`\n` },
  html: { file: 'page.html', text: '<!DOCTYPE html><html lang="nb"><head><title>Page</title></head><body><nav><a href="/">Home</a></nav><main><h1>Plan</h1><p>Draft the plan, review it with the team and then read <a href="../next.html">next</a>.</p><img src="./img/plan.png" alt="The plan"></main><footer>Footer</footer></body></html>' },
  notebook: { file: 'report.ipynb', text: JSON.stringify(notebook) },
};

// As a client reads the reply: the JSON text of its content.
const call = async (args) => JSON.parse((await callTool({}, 'import', args)).content[0].text);

/** What `portable-doc import <file> -o doc.json --json` gives: the written doc, its notices and the files beside it. */
async function cli(format, extra = []) {
  const dir = fs.mkdtempSync(path.join(tmp, `${format}-`));
  const file = path.join(dir, SAMPLES[format].file);
  fs.writeFileSync(file, SAMPLES[format].text);
  const out = path.join(dir, 'out', 'doc.json');
  fs.mkdirSync(path.dirname(out));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['import', file, '-o', out, '--json', ...extra], io), 0, r.stderr);
  const written = (name) => fs.readFileSync(path.join(dir, 'out', name));
  return { doc: JSON.parse(written('doc.json')), notices: JSON.parse(r.stdout).notices, written };
}

test('import is listed, local and read-only, takes text, format, ids and base_url, and says it never fetches', () => {
  const tool = TOOLS.find((t) => t.name === 'import');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['text', 'format']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['text', 'format', 'ids', 'base_url']);
  assert.deepEqual(tool.inputSchema.properties.format.enum, Object.keys(FORMATS));
  assert.match(tool.description, /never fetches anything/);
  assert.ok(TOOLS.find((t) => t.name === 'import_markdown'), 'import_markdown stays');
});

test('every format on main has a sample, and each gives the doc and notices portable-doc import -o doc.json gives', async () => {
  assert.deepEqual(Object.keys(SAMPLES), Object.keys(FORMATS));
  assert.ok((await cli('markdown')).notices.length, 'the Markdown sample gives notices to compare');
  for (const format of Object.keys(FORMATS)) {
    for (const ids of [false, true]) {
      const want = await cli(format, ids ? ['--ids'] : []);
      const got = await call({ text: SAMPLES[format].text, format, ...(ids ? { ids } : {}) });
      assert.deepEqual(got.doc, want.doc, `${format}${ids ? ' --ids' : ''}`);
      assert.deepEqual(got.notices, want.notices, `${format}${ids ? ' --ids' : ''}`);
    }
  }
});

test('a notebook with a PNG output returns it in images, the bytes import writes, its object form too', async () => {
  const want = await cli('notebook');
  for (const text of [SAMPLES.notebook.text, notebook]) {
    const got = await call({ text, format: 'notebook' });
    assert.deepEqual(got.images, [{ name: 'doc-cell-2.png', mime: 'image/png', data: PNG }]);
    assert.deepEqual(Buffer.from(got.images[0].data, 'base64'), want.written('doc-cell-2.png'));
    assert.equal(got.doc.blocks.find((b) => b.type === 'image').src, 'doc-cell-2.png');
  }
});

test('a data: image in Markdown is moved out as import -o does and returned in images', async () => {
  const { doc, images } = await call({ text: SAMPLES.markdown.text, format: 'markdown' });
  const dot = doc.blocks.find((b) => b.type === 'image' && b.alt === 'dot');
  assert.match(dot.src, /^\.\/doc-images\/[0-9a-f]{12}\.png$/);
  assert.deepEqual(images, [{ name: dot.src.slice(2), mime: 'image/png', data: PNG }]);
});

test('base_url makes a relative image and link full; the returned pictures keep their names', async () => {
  const base = 'https://example.org/a/';
  const md = await call({ text: SAMPLES.markdown.text, format: 'markdown', base_url: base });
  assert.ok(JSON.stringify(md.doc.blocks).includes('"src":"https://example.org/a/img/logo.png"'));
  assert.ok(JSON.stringify(md.doc.blocks).includes('"src":"./doc-images/'));
  const html = await call({ text: SAMPLES.html.text, format: 'html', base_url: base });
  assert.ok(JSON.stringify(html.doc.blocks).includes('"src":"https://example.org/a/img/plan.png"'));
  assert.ok(JSON.stringify(html.doc.blocks).includes('"href":"https://example.org/next.html"'));
  const nb = await call({ text: notebook, format: 'notebook', base_url: base });
  assert.ok(JSON.stringify(nb.doc.blocks).includes('"href":"https://example.org/a/notes.md"'));
  assert.equal(nb.doc.blocks.find((b) => b.type === 'image').src, 'doc-cell-2.png');
  await assert.rejects(call({ text: '# x', format: 'markdown', base_url: 'ftp://example.org/' }), { code: ErrorCode.InvalidParams });
});

test('a stubbed fetch that throws is never called', async () => {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = () => {
    calls++;
    throw new Error('the import tool fetched');
  };
  try {
    for (const format of Object.keys(FORMATS)) await call({ text: SAMPLES[format].text, format, base_url: 'https://example.org/' });
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(calls, 0);
});

test('a format with no importer on main, such as docx, is InvalidParams naming the formats', async () => {
  await assert.rejects(call({ text: 'x', format: 'docx' }), (error) => {
    assert.equal(error.code, ErrorCode.InvalidParams);
    assert.ok(error.message.includes(`one of ${Object.keys(FORMATS).join(', ')}`), error.message);
    return true;
  });
  await assert.rejects(call({ text: { a: 1 }, format: 'markdown' }), { code: ErrorCode.InvalidParams });
  await assert.rejects(call({ text: '{}', format: 'notebook' }), { code: ErrorCode.InvalidParams });
  await assert.rejects(call({ text: '# x', format: 'markdown', ids: 'yes' }), { code: ErrorCode.InvalidParams });
});
