// SPDX-License-Identifier: Apache-2.0
// import_notebook gives the doc and notices portable-doc import writes for a notebook, with its image
// outputs as base64 under the names the command writes them as.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { readNotebook } from '../cli/notebook-import.js';
import { TOOLS, callTool } from './tools.js';
import { MAX_IMAGE_BYTES } from './tools/import_notebook.js';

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
const call = async (args) => (await callTool({}, 'import_notebook', args)).structuredContent;
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

test('import_notebook is listed, local and read-only, and takes notebook, name, ids and all_cells', () => {
  const tool = TOOLS.find((t) => t.name === 'import_notebook');
  assert.ok(tool);
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.equal(tool.annotations.openWorldHint, false);
  assert.deepEqual(tool.inputSchema.required, ['notebook']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['notebook', 'name', 'ids', 'all_cells']);
});

test('the doc and notices are readNotebook\'s, and the PNG output comes back base64 under the same name', async () => {
  const want = readNotebook(JSON.stringify(notebook), { images: 'report' });
  const got = await call({ notebook, name: 'report' });
  assert.deepEqual(got.doc, want.doc);
  assert.deepEqual(got.notices, want.notices);
  assert.deepEqual(got.images, [{ name: 'report-cell-4.png', mime: 'image/png', data: PNG }]);
  assert.deepEqual(want.images.map((i) => i.name), ['report-cell-4.png']);
  assert.ok(JSON.stringify(got.doc).includes('"report-cell-4.png"'), 'the doc names the image file');
});

test('a notebook as text gives the same; without name the files are named notebook-cell-N', async () => {
  assert.deepEqual(await call({ notebook: JSON.stringify(notebook), name: 'report' }), await call({ notebook, name: 'report' }));
  assert.deepEqual((await call({ notebook })).images.map((i) => i.name), ['notebook-cell-4.png']);
});

test('ids gives every block an id, as import --ids', async () => {
  const want = readNotebook(JSON.stringify(notebook), { ids: true, images: 'report' });
  const got = await call({ notebook, name: 'report', ids: true });
  assert.deepEqual(got.doc, want.doc);
  assert.deepEqual(got.notices, want.notices);
  assert.ok(got.doc.blocks.every((b) => typeof b.id === 'string'));
});

test('nbformat 3 and text that is not JSON are InvalidParams with the command\'s message', async () => {
  await assert.rejects(callTool({}, 'import_notebook', { notebook: { ...notebook, nbformat: 3 } }), invalid(/nbformat 3, needs 4 or later/));
  await assert.rejects(callTool({}, 'import_notebook', { notebook: '{ not json' }), invalid(/not a Jupyter notebook: the file is not JSON/));
  await assert.rejects(callTool({}, 'import_notebook', { notebook: 4 }), invalid(/notebook must be an object or the \.ipynb text/));
  await assert.rejects(callTool({}, 'import_notebook', { notebook, name: '../x' }), invalid(/name must be a file name/));
  await assert.rejects(callTool({}, 'import_notebook', { notebook, ids: 'yes' }), invalid(/ids must be true or false/));
});

test('images past the byte cap are not sent, each named in a notice', async () => {
  const big = 'A'.repeat(Math.ceil((MAX_IMAGE_BYTES * 0.6) / 4) * 4);
  const out = (n) => ({ cell_type: 'code', metadata: {}, execution_count: n, source: 'plot()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': big } }] });
  const got = await call({ notebook: { ...notebook, cells: [out(1), out(2)] }, name: 'big' });
  assert.deepEqual(got.images.map((i) => i.name), ['big-cell-1.png']);
  const notice = got.notices.find((n) => n.code === 'notebook_image_not_sent');
  assert.equal(notice.name, 'big-cell-2.png');
  assert.equal(notice.max, MAX_IMAGE_BYTES);
  assert.ok(JSON.stringify(got.doc).includes('"big-cell-2.png"'), 'the doc still names the image not sent');
});
