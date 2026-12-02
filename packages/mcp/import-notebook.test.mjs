// SPDX-License-Identifier: Apache-2.0
// import_notebook gives the doc and notices portable-doc import writes for a notebook, and its image
// outputs as base64 under the names the import writes them to.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { readNotebook } from '../cli/notebook-import.js';
import { MAX_IMAGE_BYTES } from './tools/import_notebook.js';
import { TOOLS, callTool } from './tools.js';

// The notebook of packages/cli/notebook-import.test.mjs: a heading, a stream, an error and a PNG,
// here with an HTML output beside the PNG too.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const notebook = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: ['# Sales report\n', '\n', 'Some *notes*.\n'] },
    { cell_type: 'code', metadata: {}, execution_count: 1, source: ['print("hi")'], outputs: [{ output_type: 'stream', name: 'stdout', text: ['\u001b[32mhi\u001b[0m\n'] }] },
    { cell_type: 'code', metadata: {}, execution_count: 2, source: '1 / 0', outputs: [{ output_type: 'error', ename: 'ZeroDivisionError', evalue: 'division by zero', traceback: ['\u001b[0;31mZeroDivisionError\u001b[0m: division by zero'] }] },
    { cell_type: 'code', metadata: {}, execution_count: 3, source: 'plot()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': PNG, 'text/plain': '<Figure>', 'text/html': '<b>x</b>' } }] },
  ],
};

const call = (args) => callTool({}, 'import_notebook', args);
const refused = async (args, message) => {
  await assert.rejects(call(args), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams);
    assert.match(e.message, message);
    return true;
  });
};

test('import_notebook is listed, local, read-only and idempotent, and takes notebook, name, ids and all_cells', () => {
  const tool = TOOLS.find((t) => t.name === 'import_notebook');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['notebook']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['notebook', 'name', 'ids', 'all_cells']);
});

test('a notebook gives the doc and notices import writes, and its PNG as base64 under the same name', async () => {
  const reply = await call({ notebook, name: 'report' });
  assert.equal(reply.isError, undefined);
  const { doc, notices, images } = reply.structuredContent;
  const cli = readNotebook(JSON.stringify(notebook), { images: 'report' });
  assert.deepEqual(doc, cli.doc);
  assert.deepEqual(notices, cli.notices);
  assert.ok(notices.some((n) => n.code === 'notebook_html_left_out'));
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(doc.title, 'Sales report');
  assert.equal(doc.blocks.at(-1).src, 'report-cell-4.png');
  assert.deepEqual(images, [{ name: 'report-cell-4.png', mime: 'image/png', data: PNG }]);
  assert.deepEqual(images.map((i) => i.name), cli.images.map((i) => i.name));
  assert.deepEqual(Buffer.from(images[0].data, 'base64'), cli.images[0].data);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
});

test('the notebook as text gives the same reply; name defaults to notebook; ids as import --ids', async () => {
  const asObject = (await call({ notebook, name: 'report' })).structuredContent;
  assert.deepEqual((await call({ notebook: JSON.stringify(notebook, null, 1), name: 'report' })).structuredContent, asObject);
  assert.equal((await call({ notebook })).structuredContent.images[0].name, 'notebook-cell-4.png');
  const withIds = (await call({ notebook, name: 'report', ids: true })).structuredContent;
  const cli = readNotebook(JSON.stringify(notebook), { images: 'report', ids: true });
  assert.deepEqual(withIds.doc, cli.doc);
  assert.deepEqual(withIds.notices, cli.notices);
  assert.ok(withIds.doc.blocks.every((b) => typeof b.id === 'string'));
});

test('all_cells reads a remove-cell cell as import --all-cells does', async () => {
  const tagged = { ...notebook, cells: [...notebook.cells, { cell_type: 'markdown', metadata: { tags: ['remove-cell'] }, source: 'Secret' }] };
  const honoured = (await call({ notebook: tagged })).structuredContent;
  assert.ok(honoured.notices.some((n) => n.code === 'notebook_cell_tags'));
  assert.equal(JSON.stringify(honoured.doc).includes('Secret'), false);
  const every = (await call({ notebook: tagged, all_cells: true })).structuredContent;
  assert.deepEqual(every.doc, readNotebook(JSON.stringify(tagged), { images: 'notebook', allCells: true }).doc);
  assert.ok(JSON.stringify(every.doc).includes('Secret'));
});

test('images past the cap are named in a notice, not sent; the doc still points at them', async () => {
  const big = Buffer.alloc(Math.ceil((MAX_IMAGE_BYTES * 3) / 4) - 100, 1);
  big.set([0x89, 0x50, 0x4e, 0x47]);
  const plot = (data) => ({ cell_type: 'code', metadata: {}, source: 'plot()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': data } }] });
  const nb = { ...notebook, cells: [plot(big.toString('base64')), plot(big.toString('base64')), plot(PNG)] };
  // Over 6 MiB the reply is its JSON text alone, without structuredContent.
  const { doc, notices, images } = JSON.parse((await call({ notebook: nb, name: 'r' })).content[0].text);
  assert.deepEqual(images.map((i) => i.name), ['r-cell-1.png', 'r-cell-3.png']);
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'image').map((b) => b.src), ['r-cell-1.png', 'r-cell-2.png', 'r-cell-3.png']);
  const over = notices.filter((n) => n.code === 'notebook_image_not_sent');
  assert.deepEqual(over.map((n) => [n.name, n.bytes, n.max]), [['r-cell-2.png', big.length, MAX_IMAGE_BYTES]]);
});

test('text that is not JSON, nbformat 3, or a wrong argument is InvalidParams with the import message', async () => {
  await refused({ notebook: 'not json' }, /not a Jupyter notebook: the file is not JSON/);
  await refused({ notebook: { nbformat: 3, cells: [] } }, /nbformat 3, needs 4 or later/);
  await refused({ notebook: JSON.stringify({ nbformat: 3, cells: [] }) }, /nbformat 3, needs 4 or later/);
  await refused({ notebook: [1] }, /notebook must be/);
  await refused({ notebook, ids: 'yes' }, /ids must be true or false/);
  await refused({ notebook, all_cells: 1 }, /all_cells must be true or false/);
  await refused({ notebook, name: '../x' }, /name must be a file name start/);
});
