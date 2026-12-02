// SPDX-License-Identifier: Apache-2.0
// import reads a Jupyter notebook: Markdown cells as blocks, code cells as code in the kernel's
// language, stream and error outputs as terminal blocks without ANSI codes, a PNG written beside -o.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-notebook-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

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
const file = path.join(tmp, 'report.ipynb');
fs.writeFileSync(file, JSON.stringify(notebook));
const all = (blocks) => blocks.flatMap((b) => [b, ...all(b.children ?? [])]);

test('a notebook imports to a valid doc: Markdown cells as blocks, code as python, outputs kept, the PNG beside -o', async () => {
  const out = path.join(tmp, 'out', 'report.json');
  fs.mkdirSync(path.dirname(out));
  const r = await call(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal((await call(['validate', out])).status, 0);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Sales report');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'code', 'terminal', 'code', 'terminal', 'code', 'image']);
  assert.deepEqual(doc.blocks[2], { type: 'code', lang: 'python', value: 'print("hi")' });
  assert.equal(doc.blocks[3].children[0].value, 'hi');
  assert.match(doc.blocks[5].children[0].value, /^ZeroDivisionError: division by zero$/);
  assert.equal(doc.blocks[5].title, 'ZeroDivisionError');
  assert.equal(all(doc.blocks).some((b) => JSON.stringify(b).includes('\\u001b')), false);
  assert.equal(doc.blocks[7].src, 'report-cell-4.png');
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'out', 'report-cell-4.png')), Buffer.from(PNG, 'base64'));
});

test('two notebooks imported one after the other into one folder each keep their own images', async () => {
  const PNG_B = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
  const plot = (png) => ({ ...notebook, cells: [{ cell_type: 'code', metadata: {}, execution_count: 1, source: 'plot()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': png } }] }] });
  const dir = path.join(tmp, 'two');
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.ipynb'), JSON.stringify(plot(PNG)));
  fs.writeFileSync(path.join(dir, 'b.ipynb'), JSON.stringify(plot(PNG_B)));
  for (const n of ['a', 'b']) assert.equal((await call(['import', path.join(dir, `${n}.ipynb`), '-o', path.join(dir, 'out', `${n}.json`)])).status, 0);
  for (const [n, png] of [['a', PNG], ['b', PNG_B]]) {
    const images = JSON.parse(fs.readFileSync(path.join(dir, 'out', `${n}.json`), 'utf8')).blocks.filter((b) => b.type === 'image');
    assert.equal(images.length, 1);
    assert.deepEqual(fs.readFileSync(path.join(dir, 'out', images[0].src)), Buffer.from(png, 'base64'));
  }
});

test('on stdout the image is left out with one notice', async () => {
  const r = await call(['import', file]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).blocks.some((b) => b.type === 'image'), false);
  assert.match(r.stderr, /notebook_images_left_out at \/blocks: give -o/);
});

test('a file that is not JSON, or nbformat 3, is refused with a plain message', async () => {
  fs.writeFileSync(path.join(tmp, 'bad.ipynb'), 'not json');
  fs.writeFileSync(path.join(tmp, 'old.ipynb'), JSON.stringify({ nbformat: 3, cells: [] }));
  const bad = await call(['import', path.join(tmp, 'bad.ipynb')]);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /not a Jupyter notebook: the file is not JSON/);
  const old = await call(['import', path.join(tmp, 'old.ipynb')]);
  assert.equal(old.status, 2);
  assert.match(old.stderr, /nbformat 3, needs 4 or later/);
});
