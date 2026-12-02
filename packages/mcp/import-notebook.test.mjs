// SPDX-License-Identifier: Apache-2.0
// import_notebook gives the doc and notices portable-doc import writes for a notebook, its image outputs as base64.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { readNotebook } from '../cli/notebook-import.js';
import { MAX_IMAGE_BYTES } from './import-notebook.js';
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
    { cell_type: 'code', metadata: {}, execution_count: 3, source: 'plot()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': PNG, 'text/plain': '<Figure>', 'text/html': '<img>' } }] },
  ],
};
const invalid = (pattern) => (error) => error.code === ErrorCode.InvalidParams && pattern.test(error.message);

test('import_notebook is listed, local, read-only and idempotent, and needs notebook', () => {
  const tool = TOOLS.find((t) => t.name === 'import_notebook');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['notebook']);
});

test('the notebook gives the doc and notices import writes, its PNG as base64 under the same name', async () => {
  const reply = await callTool({}, 'import_notebook', { notebook, name: 'report' });
  assert.equal(reply.isError, undefined);
  const { doc, notices, images } = reply.structuredContent;
  const cli = readNotebook(JSON.stringify(notebook), { images: 'report' });
  assert.deepEqual(doc, cli.doc);
  assert.deepEqual(notices, cli.notices);
  assert.equal(notices.some((n) => n.code === 'notebook_html_left_out'), true);
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(doc.title, 'Sales report');
  assert.deepEqual(images, [{ name: 'report-cell-4.png', mime: 'image/png', data: PNG }]);
  assert.equal(images[0].name, cli.images[0].name);
  assert.equal(doc.blocks.at(-1).src, 'report-cell-4.png');
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
});

test('a notebook as text gives the same reply; name defaults to notebook; ids adds id_added notices as import --ids', async () => {
  const asText = (await callTool({}, 'import_notebook', { notebook: JSON.stringify(notebook), name: 'report' })).structuredContent;
  assert.deepEqual(asText, (await callTool({}, 'import_notebook', { notebook, name: 'report' })).structuredContent);
  assert.equal((await callTool({}, 'import_notebook', { notebook })).structuredContent.images[0].name, 'notebook-cell-4.png');
  const withIds = (await callTool({}, 'import_notebook', { notebook, ids: true })).structuredContent;
  const cli = readNotebook(JSON.stringify(notebook), { ids: true, images: 'notebook' });
  assert.deepEqual(withIds.doc, cli.doc);
  assert.deepEqual(withIds.notices, cli.notices);
  assert.ok(withIds.doc.blocks.every((b) => typeof b.id === 'string'));
});

test('images over the byte cap are named in a notice, not sent, and their block still names the file', async () => {
  const big = Buffer.alloc(MAX_IMAGE_BYTES - 10, 1).toString('base64');
  const plot = (png) => ({ cell_type: 'code', metadata: {}, source: 'plot()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': png } }] });
  const nb = { ...notebook, cells: [plot(big), plot(PNG)] };
  const { doc, notices, images } = (await callTool({}, 'import_notebook', { notebook: nb, name: 'r' })).structuredContent;
  assert.deepEqual(images.map((i) => i.name), ['r-cell-1.png']);
  const left = notices.filter((n) => n.code === 'notebook_image_not_sent');
  assert.equal(left.length, 1);
  assert.equal(left[0].name, 'r-cell-2.png');
  assert.equal(left[0].max, MAX_IMAGE_BYTES);
  assert.equal(doc.blocks[left[0].path.split('/')[2]].src, 'r-cell-2.png');
});

test('text that is not JSON, nbformat 3 and bad arguments are InvalidParams with import\'s message', async () => {
  await assert.rejects(callTool({}, 'import_notebook', { notebook: 'not json' }), invalid(/^.*not a Jupyter notebook: the file is not JSON$/));
  await assert.rejects(callTool({}, 'import_notebook', { notebook: { nbformat: 3, cells: [] } }), invalid(/nbformat 3, needs 4 or later/));
  await assert.rejects(callTool({}, 'import_notebook', { notebook: 4 }), invalid(/notebook must be/));
  await assert.rejects(callTool({}, 'import_notebook', { notebook, ids: 'yes' }), invalid(/ids must be true or false/));
  await assert.rejects(callTool({}, 'import_notebook', { notebook, name: '../x' }), invalid(/name must be a file name/));
});
