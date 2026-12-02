// SPDX-License-Identifier: Apache-2.0
// import_notebook gives the doc and notices portable-doc import gives a notebook, and its image outputs as base64.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { readNotebook } from '../cli/notebook-import.js';
import { MAX_NOTEBOOK_IMAGE_BYTES } from './import-notebook.js';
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

const call = async (args) => {
  const reply = await callTool({}, 'import_notebook', args);
  assert.equal(reply.isError, undefined);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  return reply.structuredContent;
};

test('import_notebook is listed, local, read-only and idempotent, and needs only the notebook', () => {
  const tool = TOOLS.find((t) => t.name === 'import_notebook');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['notebook']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties).sort(), ['ids', 'name', 'notebook']);
});

test('the doc and notices are what readNotebook gives, the PNG comes back base64 under the same name', async () => {
  const cli = readNotebook(JSON.stringify(notebook), { images: 'report' });
  const { doc, notices, images } = await call({ notebook, name: 'report' });
  assert.deepEqual(doc, cli.doc);
  assert.deepEqual(notices, cli.notices);
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(doc.blocks.at(-1).src, 'report-cell-4.png');
  assert.deepEqual(images, [{ name: 'report-cell-4.png', mime: 'image/png', data: PNG }]);
  assert.deepEqual(Buffer.from(images[0].data, 'base64'), cli.images[0].data);
});

test('a notebook as text gives the same reply; with no name the images are named notebook-cell-n', async () => {
  assert.deepEqual(await call({ notebook: JSON.stringify(notebook), name: 'report' }), await call({ notebook, name: 'report' }));
  const { doc, images } = await call({ notebook: JSON.stringify(notebook) });
  assert.equal(doc.blocks.at(-1).src, 'notebook-cell-4.png');
  assert.equal(images[0].name, 'notebook-cell-4.png');
});

test('ids: true gives every block an id and the id_added notices, as portable-doc import --ids', async () => {
  const cli = readNotebook(JSON.stringify(notebook), { ids: true, images: 'report' });
  const { doc, notices } = await call({ notebook, name: 'report', ids: true });
  assert.deepEqual(doc, cli.doc);
  assert.deepEqual(notices, cli.notices);
  assert.ok(doc.blocks.every((b) => typeof b.id === 'string'));
});

test('images past the byte cap are not sent but named in a notice', async () => {
  const big = Buffer.alloc(MAX_NOTEBOOK_IMAGE_BYTES - 10, 1).toString('base64');
  const cell = (png) => ({ cell_type: 'code', metadata: {}, execution_count: 1, source: 'plot()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': png } }] });
  const { doc, notices, images } = await call({ notebook: { ...notebook, cells: [cell(big), cell(big)] }, name: 'r' });
  assert.deepEqual(images.map((i) => i.name), ['r-cell-1.png']);
  assert.deepEqual(notices, [{ code: 'notebook_image_not_sent', path: '/blocks/3', name: 'r-cell-2.png', bytes: MAX_NOTEBOOK_IMAGE_BYTES - 10, max: MAX_NOTEBOOK_IMAGE_BYTES, fix: 'import with portable-doc import -o, which writes each image beside the doc' }]);
  assert.equal(doc.blocks[3].src, 'r-cell-2.png');
});

test('text that is not JSON, nbformat 3, or a bad name is InvalidParams with the command line\'s message', async () => {
  const refused = (args, pattern) => assert.rejects(callTool({}, 'import_notebook', args), (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message));
  await refused({ notebook: 'not json' }, /not a Jupyter notebook: the file is not JSON/);
  await refused({ notebook: { nbformat: 3, cells: [] } }, /nbformat 3, needs 4 or later/);
  await refused({ notebook: 3 }, /notebook must be/);
  await refused({ notebook, name: '../x' }, /name must be a file name/);
  await refused({ notebook, ids: 'yes' }, /ids must be true or false/);
});
