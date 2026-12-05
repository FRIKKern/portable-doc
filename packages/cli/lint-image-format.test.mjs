// SPDX-License-Identifier: Apache-2.0
// lint's image-format: with lint.imageFormat true, a BMP, TIFF, HEIC or HEIF image (by its address's ending, or a
// data: image's type) and a GIF over lint.maxGifKB (a local file in the doc's folder, never one outside it, or a
// data: GIF by its decoded size), each with the format to save it as; off by default, not fixable, the same in MCP.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const KB = 1024;
const image = (src) => ({ type: 'image', src, alt: 'Boats in the harbour' });
const ours = (problems) => problems.filter((p) => p.rule === 'image-format');
const on = (blocks, options) => ours(lint(blocks, String, { imageFormat: true, ...options }));
const dataGif = (bytes) => `data:image/gif;base64,${Buffer.alloc(bytes).toString('base64')}`;

/** The CLI's `lint --json` problems for the doc `blocks` at site/doc.json, with `files` (path to bytes) under a temp git root. */
async function cli(blocks, { config = { lint: { imageFormat: true } }, files = {}, args = [] } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'image-format-')));
  fs.mkdirSync(path.join(root, '.git'));
  fs.mkdirSync(path.join(root, 'site', 'img'), { recursive: true });
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(root, name), Buffer.alloc(bytes));
  const doc = path.join(root, 'site', 'doc.json');
  fs.writeFileSync(doc, JSON.stringify({ blocks }));
  if (config) fs.writeFileSync(path.join(root, 'site', 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(path.join(root, 'site'));
  try {
    r.status = await main(['lint', 'doc.json', ...(args.length ? args : ['--json'])], io);
    r.doc = JSON.parse(fs.readFileSync(doc, 'utf8'));
  } finally {
    process.chdir(back);
    fs.rmSync(root, { recursive: true });
  }
  assert.ok(r.status < 2, r.stderr);
  return args.length ? r : JSON.parse(r.stdout);
}

test('a .bmp and a .heic image are flagged with the format to save them as; .tiff and a web .heif too, a .png not', () => {
  assert.deepEqual(on([image('img/screen.bmp'), image('img/boat.heic'), image('img/boat.png')]), [
    { rule: 'image-format', path: '/blocks/0', message: 'the image img/screen.bmp is BMP, which is uncompressed and heavy, and many mail apps do not show it; save it as PNG if it is a screenshot, or as WebP or JPEG if it is a photo' },
    { rule: 'image-format', path: '/blocks/1', message: "the image img/boat.heic is HEIC, which is shown by few browsers and mail apps outside Apple's; save it as PNG if it is a screenshot, or as WebP or JPEG if it is a photo" },
  ]);
  assert.match(on([image('scan.TIFF')])[0].message, /^the image scan\.TIFF is TIFF, which is heavy, and most browsers and mail apps do not show it; save it as PNG/);
  assert.match(on([image('https://example.com/boat.heif?v=2#top')])[0].message, /is HEIF, /);
  assert.deepEqual(on([{ type: 'figure', src: 'img/chart.tif', caption: 'Tides' }]).map((p) => p.path), ['/blocks/0']);
  assert.deepEqual(on([image('img/boat.jpg'), image('img/boat.webp'), image('img/bmp-notes.png')]), []);
});

test('a data: image is judged by its type and decoded size: a data:image/tiff is flagged, a 2 MB data: GIF too, a 200 KB one not', () => {
  assert.match(on([image('data:image/tiff;base64,AAAA')])[0].message, /^the data: image is TIFF, /);
  assert.deepEqual(on([image('data:image/png;base64,AAAA')]), []);
  assert.match(on([image(dataGif(2048 * KB))])[0].message, /^the data: image is a 2048 KB GIF, more than 1024 KB, .*make it a short video, or a smaller image$/);
  assert.deepEqual(on([image(dataGif(200 * KB))]), []);
  assert.deepEqual(on([image(dataGif(200 * KB))], { maxGifKB: 100 }).map((p) => p.path), ['/blocks/0']);
});

test('a 2 MB local GIF is flagged and a 200 KB one is not; a ../outside.gif is not read; lint.maxGifKB sets the limit', async () => {
  const files = { 'site/img/big.gif': 2048 * KB, 'site/img/small.gif': 200 * KB, 'outside.gif': 4096 * KB };
  const blocks = [image('img/big.gif'), image('img/small.gif'), image('../outside.gif'), image('https://example.com/huge.gif')];
  const problems = ours(await cli(blocks, { files }));
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0']);
  assert.match(problems[0].message, /^the image img\/big\.gif is a 2048 KB GIF, more than 1024 KB, so every page and email that shows it loads slower; make it a short video, or a smaller image$/);
  assert.deepEqual(ours(await cli(blocks, { files, config: { lint: { imageFormat: true, maxGifKB: 4096 } } })), []);
  assert.deepEqual(ours(await cli(blocks, { files, config: { lint: { imageFormat: true, maxGifKB: 100 } } })).map((p) => p.path), ['/blocks/0', '/blocks/1']);
});

test('off by default; lint --fix leaves it; lint.severity applies; a wrong value is refused', async () => {
  const blocks = [image('img/screen.bmp')];
  assert.deepEqual(ours(lint(blocks)), []);
  assert.deepEqual(ours(await cli(blocks, { config: null })), []);
  assert.equal(LINT_FIXABLE.has('image-format'), false);
  const fixed = await cli(blocks, { args: ['--fix'] });
  assert.deepEqual(fixed.doc, { blocks }, 'lint --fix converts no image');
  const error = await cli(blocks, { config: { lint: { imageFormat: true, severity: { 'image-format': 'error' } } } });
  assert.deepEqual(ours(error).map((p) => p.severity), ['error']);
  assert.deepEqual(ours(await cli(blocks, { config: { lint: { imageFormat: true, severity: { 'image-format': 'off' } } } })), []);
  for (const lintConfig of [{ imageFormat: 'yes' }, { imageFormat: true, maxGifKB: 50 }]) {
    const e = await callTool({}, 'lint', { doc: { blocks }, config: { lint: lintConfig } }).then(() => null, (err) => err);
    assert.match(e?.message ?? '', /"lint\.(imageFormat" must be true or false|maxGifKB" must be a whole number from 100 to 50000)/, JSON.stringify(lintConfig));
  }
});

test('MCP lint gives the CLI rows, a data: GIF over lint.maxGifKB too', async () => {
  const strip = (p) => ({ rule: p.rule, path: p.path, message: p.message });
  const blocks = [image('img/screen.bmp'), image('img/boat.heic'), image('img/boat.png')];
  const rows = ours(await cli(blocks)).map(strip);
  assert.equal(rows.length, 2);
  const mcp = async (doc, config) => ours((await callTool({}, 'lint', { doc, ...(config && { config }) })).structuredContent.problems);
  assert.deepEqual((await mcp({ blocks }, { lint: { imageFormat: true } })).map(strip), rows);
  assert.deepEqual(await mcp({ blocks }), [], 'off by default');
  const gif = { blocks: [image(dataGif(200 * KB))] };
  assert.deepEqual((await mcp(gif, { lint: { imageFormat: true, maxGifKB: 100 } })).map((p) => p.path), ['/blocks/0']);
});
