// SPDX-License-Identifier: Apache-2.0
// import_notebook gives what portable-doc import writes for a notebook: the same doc and notices, and each
// image output base64 under the file name the command line writes beside -o.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { readNotebook } from '../cli/notebook-import.js';
import { MAX_IMAGE_BYTES } from './tools/import_notebook.js';
import { TOOLS, callTool } from './tools.js';

// The notebook of packages/cli/notebook-import.test.mjs.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const notebook = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: ['# Sales report\n', '\n', 'Some *notes*.\n'] },
    { cell_type: 'code', metadata: {}, execution_count: 1, source: ['print("hi")'], outputs: [{ output_type: 'stream', name: 'stdout', text: ['\u001b[32mhi\u001b[0m\n'] }] },
    { cell_type: 'code', metadata: {}, execution_count: 2, source: '1 / 0', outputs: [{ output_type: 'error', ename: 'ZeroDivisionError', evalue: 'division by zero', traceback: ['\u001b[0;31mZeroDivisionError\u001b[0m: division by zero'] }] },
    { cell_type: 'code', metadata: {}, execution_count: 3, source: 'plot()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': PNG, 'text/plain': '<Figure>' } }] },
  ],
};
const text = JSON.stringify(notebook);

test('import_notebook is listed, local, read-only and idempotent, and needs notebook', () => {
  const tool = TOOLS.find((t) => t.name === 'import_notebook');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['notebook']);
});

test('a notebook gives the doc and notices portable-doc import writes, its PNG base64 under the same name', async () => {
  const reply = await callTool({}, 'import_notebook', { notebook, name: 'report.json' });
  assert.equal(reply.isError, undefined);
  const cli = readNotebook(text, { images: 'report' });
  const { doc, notices, images } = reply.structuredContent;
  assert.deepEqual(doc, cli.doc);
  assert.deepEqual(notices, cli.notices);
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(images, [{ name: 'report-cell-4.png', mime: 'image/png', data: PNG }]);
  assert.deepEqual(images.map((i) => [i.name, Buffer.from(i.data, 'base64')]), cli.images.map((i) => [i.name, i.data]));
  assert.ok(doc.blocks.some((b) => b.type === 'image' && b.src === 'report-cell-4.png'));
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
});

test('the notebook as text gives the same reply; ids adds ids as import --ids does', async () => {
  assert.deepEqual((await callTool({}, 'import_notebook', { notebook: text, name: 'report.json' })).structuredContent, (await callTool({}, 'import_notebook', { notebook, name: 'report.json' })).structuredContent);
  const withIds = (await callTool({}, 'import_notebook', { notebook: text, ids: true })).structuredContent;
  const cli = readNotebook(text, { ids: true, images: 'notebook' });
  assert.deepEqual(withIds.doc, cli.doc);
  assert.deepEqual(withIds.notices, cli.notices);
  assert.ok(withIds.notices.some((n) => n.code === 'id_added'));
  assert.equal(withIds.images[0].name, 'notebook-cell-4.png');
});

test('images past the byte cap are named in a notice, not sent', async () => {
  const big = 'A'.repeat(Math.ceil((MAX_IMAGE_BYTES + 3) / 3) * 4);
  const cells = [...notebook.cells, { cell_type: 'code', metadata: {}, source: 'big()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': big } }] }];
  const { doc, notices, images } = (await callTool({}, 'import_notebook', { notebook: { ...notebook, cells }, name: 'r.json' })).structuredContent;
  assert.deepEqual(images.map((i) => i.name), ['r-cell-4.png']);
  const kept = notices.find((n) => n.code === 'notebook_image_not_sent');
  assert.equal(kept.name, 'r-cell-5.png');
  assert.equal(kept.max, MAX_IMAGE_BYTES);
  assert.equal(doc.blocks[Number(kept.path.split('/')[2])].src, 'r-cell-5.png');
});

test('nbformat 3, text that is not JSON and a notebook that is neither are InvalidParams with the command line message', async () => {
  const cases = [
    [{ notebook: { ...notebook, nbformat: 3 } }, readNotebook(JSON.stringify({ ...notebook, nbformat: 3 })).failure.message],
    [{ notebook: 'not json' }, readNotebook('not json').failure.message],
    [{ notebook: 5 }, 'notebook must be the .ipynb JSON: an object, or its text'],
    [{ notebook, name: 'out/report.json' }, 'name must be a file name without a folder, such as report.json'],
  ];
  for (const [args, message] of cases) {
    await assert.rejects(callTool({}, 'import_notebook', args), (e) => {
      assert.equal(e.code, ErrorCode.InvalidParams, JSON.stringify(args).slice(0, 80));
      assert.ok(e.message.includes(message), `${e.message} has ${message}`);
      return true;
    });
  }
  assert.match(readNotebook(JSON.stringify({ ...notebook, nbformat: 3 })).failure.message, /nbformat 3/);
});
