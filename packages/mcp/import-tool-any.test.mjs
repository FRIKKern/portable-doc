// SPDX-License-Identifier: Apache-2.0
// The import tool gives, for each format, the doc and notices `portable-doc import doc.<ext> -o doc.json`
// writes for the same text, and the images it writes beside the doc; it never fetches.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { FORMATS } from './tools/import.js';
import { TOOLS, callTool } from './tools.js';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const notebook = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: ['# Sales report\n', '\n', 'Some *notes*.\n'] },
    { cell_type: 'code', metadata: {}, execution_count: 1, source: 'plot()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': PNG, 'text/plain': '<Figure>' } }] },
  ],
};

// One sample per format, each with a relative link or image and something the import notices.
const SAMPLES = {
  markdown: `---\ntitle: Tides\nlang: en\n---\n# Tides\n\nSee [the moon](moon.md) and *more*.\n\n![dot](data:image/png;base64,${PNG})\n\n![map](img/map.png)\n`,
  mdx: "import Note from './note'\n\n# Tides\n\n<Note>High water</Note>\n\nAt {time} see [the moon](moon.mdx).\n\n![map](img/map.png)\n",
  html: '<html lang="en"><head><title>Tides</title></head><body><nav><a href="/">Home</a></nav><article><h1>Tides</h1><p>See <a href="./moon.html">the moon</a>.</p><p><img src="./img/map.png" alt="map"></p></article><script>x()</script></body></html>',
  notebook: JSON.stringify(notebook),
  asciidoc: '= Tides\n\n== High water\n\nSee link:moon.html[the moon] and *more*.\n\nimage::img/map.png[map]\n\nNOTE: Check the chart.\n',
  rst: 'Tides\n=====\n\nSee `the moon <moon.html>`_ and *more*.\n\n.. image:: img/map.png\n   :alt: map\n\n.. note::\n\n   Check the chart.\n\n.. unknown-directive:: x\n',
  org: '#+TITLE: Tides\n* High water\nSee [[file:moon.org][the moon]] and /more/.\n- [ ] check\n:PROPERTIES:\n:ID: x\n:END:\n',
  latex: '\\title{Tides}\n\\begin{document}\n\\section{High water}\nSee \\href{moon.html}{the moon} and \\emph{more}. \\unknown{x}\n\\includegraphics{img/map.png}\n\\end{document}\n',
  confluence: '<h1>Tides</h1><p>See <a href="moon.html">the moon</a>.</p><ac:structured-macro ac:name="info"><ac:rich-text-body><p>Check the chart.</p></ac:rich-text-body></ac:structured-macro><ac:structured-macro ac:name="chart"><ac:parameter ac:name="x">1</ac:parameter></ac:structured-macro>',
  csv: 'place,height\nOslo,1.2\nBergen\n',
  tsv: 'place\theight\nOslo\t1.2\n',
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** What `portable-doc import doc.<ext> -o doc.json --json` writes for `text`: { doc, notices, dir }. */
async function cli(format, text) {
  const dir = fs.mkdtempSync(path.join(tmp, `${format}-`));
  const file = path.join(dir, `doc.${FORMATS[format].ext}`);
  fs.writeFileSync(file, text);
  let stdout = '';
  let stderr = '';
  const io = { stdout: (t) => void (stdout += t), stderr: (t) => void (stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const status = await main(['import', file, '-o', path.join(dir, 'doc.json'), '--json'], io);
  assert.equal(status, 0, `${format}: ${stdout}${stderr}`);
  return { doc: JSON.parse(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8')), notices: JSON.parse(stdout).notices, dir };
}

const call = (args) => callTool({}, 'import', args);
const refused = async (args, message) => {
  await assert.rejects(call(args), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams);
    assert.match(e.message, message);
    return true;
  });
};

test('import is listed, local, takes text, format, name, ids and base_url, and says it never fetches', () => {
  const tool = TOOLS.find((t) => t.name === 'import');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['text', 'format']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['text', 'format', 'name', 'ids', 'base_url']);
  assert.deepEqual(tool.inputSchema.properties.format.enum, Object.keys(FORMATS));
  assert.match(tool.description, /never fetches anything/);
  assert.ok(TOOLS.some((t) => t.name === 'import_markdown'), 'import_markdown stays');
});

test('every format has a sample here', () => {
  assert.deepEqual(Object.keys(SAMPLES).sort(), Object.keys(FORMATS).sort());
});

for (const format of Object.keys(SAMPLES)) {
  for (const ids of [false, true]) {
    test(`${format}${ids ? ' with ids' : ''} gives the doc, notices and images portable-doc import writes`, async () => {
      const want = await cli(format, SAMPLES[format]);
      if (ids) {
        // --ids again, through the same CLI.
        const file = fs.readdirSync(want.dir).find((f) => f.startsWith('doc.') && f !== 'doc.json');
        let stdout = '';
        const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
        assert.equal(await main(['import', path.join(want.dir, file), '-o', path.join(want.dir, 'doc.json'), '--json', '--ids'], io), 0);
        want.doc = JSON.parse(fs.readFileSync(path.join(want.dir, 'doc.json'), 'utf8'));
        want.notices = JSON.parse(stdout).notices;
      }
      const reply = await call({ text: SAMPLES[format], format, ...(ids ? { ids } : {}) });
      assert.equal(reply.isError, undefined);
      const { doc, notices, images } = reply.structuredContent;
      assert.deepEqual(doc, want.doc);
      assert.deepEqual(notices, want.notices);
      assert.ok(doc.blocks.length > 0);
      for (const image of images) assert.deepEqual(Buffer.from(image.data, 'base64'), fs.readFileSync(path.join(want.dir, image.name)), image.name);
      assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
    });
  }
}

test('a notebook with a PNG output, as text or as an object, returns it in images', async () => {
  for (const text of [notebook, JSON.stringify(notebook)]) {
    const { doc, images } = (await call({ text, format: 'notebook', name: 'report' })).structuredContent;
    assert.equal(doc.blocks.at(-1).src, 'report-cell-2.png');
    assert.deepEqual(images, [{ name: 'report-cell-2.png', mime: 'image/png', data: PNG }]);
  }
});

test('a data: picture is written out as import -o does, and returned in images', async () => {
  const { doc, images } = (await call({ text: SAMPLES.markdown, format: 'markdown' })).structuredContent;
  assert.equal(images.length, 1);
  assert.match(images[0].name, /^doc-images\/[0-9a-f]{12}\.png$/);
  assert.equal(images[0].mime, 'image/png');
  assert.equal(images[0].data, PNG);
  assert.ok(JSON.stringify(doc).includes(`"src":"./${images[0].name}"`));
});

test('base_url makes a relative image and link full, in the result only', async () => {
  for (const format of ['markdown', 'html']) {
    const { doc } = (await call({ text: SAMPLES[format], format, base_url: 'https://example.com/docs/' })).structuredContent;
    const text = JSON.stringify(doc);
    assert.ok(text.includes('"src":"https://example.com/docs/img/map.png"'), `${format}: ${text}`);
    assert.ok(text.includes('https://example.com/docs/moon.'), `${format}: ${text}`);
  }
  await refused({ text: '# a', format: 'markdown', base_url: 'docs/' }, /base_url must be an absolute http or https address/);
  await refused({ text: '# a', format: 'markdown', base_url: 'file:///etc/' }, /base_url/);
});

test('the tool never calls fetch, whatever the format and base_url', async () => {
  const real = globalThis.fetch;
  let called = 0;
  globalThis.fetch = async () => {
    called += 1;
    throw new Error('import must not fetch');
  };
  try {
    for (const format of Object.keys(SAMPLES)) await call({ text: SAMPLES[format], format, base_url: 'https://example.com/' });
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(called, 0);
});

test('an unknown format, docx before its importer lands, is InvalidParams naming the formats', async () => {
  const names = Object.keys(FORMATS).join(', ');
  for (const format of ['docx', 'Markdown', 'toString']) await refused({ text: 'x', format }, new RegExp(`format must be one of ${names}`));
});

test('bad text, name and ids are InvalidParams', async () => {
  await refused({ text: { blocks: [] }, format: 'markdown' }, /text must be a string/);
  await refused({ text: 42, format: 'notebook' }, /text must be the notebook's JSON/);
  await refused({ text: 'not json', format: 'notebook' }, /JSON/);
  await refused({ text: '# a', format: 'markdown', ids: 'yes' }, /ids must be true or false/);
  await refused({ text: '# a', format: 'markdown', name: '../x' }, /name must be a file name start/);
  await refused({ text: 'x'.repeat(16 * 1024 * 1024 + 1), format: 'markdown' }, /text is over/);
});
