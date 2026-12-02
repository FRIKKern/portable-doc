// SPDX-License-Identifier: Apache-2.0
// import_notebook gives the doc and notices portable-doc import writes for a notebook, and its image outputs as base64.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { readNotebook } from '../cli/notebook-import.js';
import { MAX_IMAGE_BYTES } from './import-notebook.js';
import { callTool } from './tools.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-notebook-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The notebook notebook-import.test.mjs imports.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const notebook = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: ['# Sales report\n', '\n', 'Some *notes*.\n'] },
    { cell_type: 'code', metadata: {}, execution_count: 1, source: ['print("hi")'], outputs: [{ output_type: 'stream', name: 'stdout', text: ['\u001b[32mhi\u001b[0m\n'] }] },
    { cell_type: 'code', metadata: {}, execution_count: 2, source: '1 / 0', outputs: [{ output_type: 'error', ename: 'ZeroDivisionError', evalue: 'division by zero', traceback: ['\u001b[0;31mZeroDivisionError\u001b[0m: division by zero'] }] },
    { cell_type: 'code', metadata: {}, execution_count: 3, source: 'plot()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': PNG, 'text/plain': '<Figure>', 'text/html': '<div></div>' } }] },
  ],
};

// content always carries the whole reply; structuredContent only when both copies fit.
const call = async (args) => JSON.parse((await callTool({}, 'import_notebook', args)).content[0].text);
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('the notebook gives the doc and notices import writes, its PNG as base64 under the same name', async () => {
  const got = await call({ notebook, name: 'report.json' });
  const read = readNotebook(JSON.stringify(notebook), { images: 'report' });
  assert.deepEqual(got.doc, read.doc);
  assert.deepEqual(got.notices, read.notices);
  assert.equal(got.notices[0].code, 'notebook_html_left_out');
  assert.deepEqual(got.images, [{ name: 'report-cell-4.png', mime: 'image/png', data: PNG }]);
  assert.equal(got.doc.blocks.at(-1).src, 'report-cell-4.png');
  // What portable-doc import -o writes, file for file.
  const file = path.join(tmp, 'report.ipynb');
  fs.writeFileSync(file, JSON.stringify(notebook));
  const out = path.join(tmp, 'report.json');
  const r = await cli(['import', file, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).notices, got.notices);
  assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), got.doc);
  assert.equal(fs.readFileSync(path.join(tmp, got.images[0].name)).toString('base64'), got.images[0].data);
});

test('a notebook as text gives the same reply; ids: true ids every block, as import --ids', async () => {
  assert.deepEqual(await call({ notebook: JSON.stringify(notebook), name: 'report' }), await call({ notebook, name: 'report.json' }));
  const withIds = await call({ notebook, ids: true });
  assert.ok(withIds.doc.blocks.every((b) => typeof b.id === 'string'));
  assert.deepEqual(withIds.doc, readNotebook(JSON.stringify(notebook), { ids: true, images: 'notebook' }).doc);
  assert.equal(withIds.images[0].name, 'notebook-cell-4.png');
});

test('images past the byte cap are named in a notice, not sent', async () => {
  const big = Buffer.alloc(MAX_IMAGE_BYTES - 10).toString('base64');
  const plot = (png, n) => ({ cell_type: 'code', metadata: {}, execution_count: n, source: 'plot()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': png } }] });
  const got = await call({ notebook: { ...notebook, cells: [plot(big, 1), plot(big, 2), plot(PNG, 3)] }, name: 'r' });
  assert.deepEqual(got.images.map((i) => i.name), ['r-cell-1.png', 'r-cell-3.png']);
  const left = got.notices.find((n) => n.code === 'notebook_image_not_sent');
  assert.deepEqual({ ...left, fix: undefined }, { code: 'notebook_image_not_sent', path: '/blocks/3', name: 'r-cell-2.png', bytes: MAX_IMAGE_BYTES - 10, max: MAX_IMAGE_BYTES, fix: undefined });
  assert.equal(got.doc.blocks[3].src, 'r-cell-2.png');
});

test('nbformat 3, text that is not JSON, or a bad argument is InvalidParams with the message import gives', async () => {
  await assert.rejects(callTool({}, 'import_notebook', { notebook: { nbformat: 3, cells: [] } }), invalid(/nbformat 3, needs 4 or later/));
  await assert.rejects(callTool({}, 'import_notebook', { notebook: 'not json' }), invalid(/not a Jupyter notebook: the file is not JSON/));
  await assert.rejects(callTool({}, 'import_notebook', { notebook: [] }), invalid(/notebook must be/));
  await assert.rejects(callTool({}, 'import_notebook', { notebook, ids: 'yes' }), invalid(/ids must be true or false/));
  await assert.rejects(callTool({}, 'import_notebook', { notebook, name: 'a/b.json' }), invalid(/name must be a file name/));
});
