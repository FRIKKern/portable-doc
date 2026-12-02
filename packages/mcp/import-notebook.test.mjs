// SPDX-License-Identifier: Apache-2.0
// import_notebook gives the doc and notices portable-doc import writes for a notebook, and its image
// outputs as base64 under the names the CLI writes them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { readNotebook } from '../cli/notebook-import.js';
import { MAX_IMAGE_BYTES } from './import-notebook.js';
import { TOOLS, callTool } from './tools.js';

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

async function refused(promise, pattern) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.code, ErrorCode.InvalidParams);
    assert.match(error.message, pattern);
    return true;
  });
}

test('import_notebook is listed, local and takes notebook, ids and name', () => {
  const tool = TOOLS.find((t) => t.name === 'import_notebook');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['notebook']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['notebook', 'ids', 'name']);
});

test('a notebook gives the doc and notices import writes, its PNG as base64 under the same name', async () => {
  const want = readNotebook(text, { images: 'report' });
  const reply = await callTool({}, 'import_notebook', { notebook, name: 'report.json' });
  assert.equal(reply.isError, undefined);
  const { doc, notices, images } = reply.structuredContent;
  assert.deepEqual(doc, want.doc);
  assert.deepEqual(notices, want.notices);
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(images, [{ name: 'report-cell-4.png', mime: 'image/png', data: PNG }]);
  assert.ok(doc.blocks.some((b) => b.type === 'image' && b.src === 'report-cell-4.png'));
});

test('a notebook as text gives the same reply, named doc-cell-4.png by default', async () => {
  const asText = (await callTool({}, 'import_notebook', { notebook: text })).structuredContent;
  const asObject = (await callTool({}, 'import_notebook', { notebook })).structuredContent;
  assert.deepEqual(asText, asObject);
  assert.deepEqual(asText.doc, readNotebook(text, { images: 'doc' }).doc);
  assert.equal(asText.images[0].name, 'doc-cell-4.png');
});

test('ids: true gives the doc and notices import --ids writes', async () => {
  const want = readNotebook(text, { ids: true, images: 'doc' });
  const got = (await callTool({}, 'import_notebook', { notebook, ids: true })).structuredContent;
  assert.deepEqual(got.doc, want.doc);
  assert.deepEqual(got.notices, want.notices);
  assert.ok(got.doc.blocks.every((b) => typeof b.id === 'string'));
});

test('images past the byte cap are named in notices, not sent', async () => {
  const big = Buffer.alloc(MAX_IMAGE_BYTES - 10).toString('base64');
  const two = { ...notebook, cells: [...notebook.cells, { cell_type: 'code', metadata: {}, source: 'big()', outputs: [{ output_type: 'display_data', data: { 'image/png': big } }] }] };
  const got = (await callTool({}, 'import_notebook', { notebook: JSON.stringify(two) })).structuredContent;
  assert.deepEqual(got.images.map((i) => i.name), ['doc-cell-4.png']);
  const notice = got.notices.find((n) => n.code === 'notebook_image_not_sent');
  assert.equal(notice.name, 'doc-cell-5.png');
  assert.equal(notice.bytes, MAX_IMAGE_BYTES - 10);
  assert.equal(got.doc.blocks[Number(notice.path.split('/')[2])].src, 'doc-cell-5.png');
});

test('nbformat 3 and text that is not JSON are InvalidParams with the message import gives', async () => {
  await refused(callTool({}, 'import_notebook', { notebook: { ...notebook, nbformat: 3 } }), /nbformat 3, needs 4 or later/);
  await refused(callTool({}, 'import_notebook', { notebook: '{ not json' }), /^.*not a Jupyter notebook: the file is not JSON/);
  await refused(callTool({}, 'import_notebook', { notebook: 4 }), /notebook must be the \.ipynb JSON/);
  await refused(callTool({}, 'import_notebook', { notebook, name: '' }), /name must be a file name/);
});
