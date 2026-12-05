// SPDX-License-Identifier: Apache-2.0
// lint's image-format: a BMP, TIFF or HEIC image (by its address's ending, or a data: image's MIME type) named
// with the format to save it as, and a GIF over lint.maxGifKB (a local file in the doc's folder, never one
// outside it, or a data: image by its decoded size); off until lint.imageFormat, and the same rows from MCP lint.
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
const ON = { lint: { imageFormat: true } };
const image = (src) => ({ type: 'image', src, alt: 'Boats in the harbour' });
const ours = (problems) => problems.filter((p) => p.rule === 'image-format').map((p) => p.path);
const data = (mime, bytes) => `data:${mime};base64,${Buffer.alloc(bytes).toString('base64')}`;

/** The CLI's `lint --json` problems for the doc `blocks` at site/doc.json, with `files` (path to bytes) beside it in a temp git root. */
async function cli(blocks, { config, files = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'image-format-'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.mkdirSync(path.join(root, 'site', 'img'), { recursive: true });
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(root, name), Buffer.alloc(bytes));
  fs.writeFileSync(path.join(root, 'site', 'doc.json'), JSON.stringify({ blocks }));
  if (config) fs.writeFileSync(path.join(root, 'site', 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(path.join(root, 'site'));
  try {
    r.status = await main(['lint', 'doc.json', '--json'], io);
  } finally {
    process.chdir(back);
    fs.rmSync(root, { recursive: true });
  }
  assert.ok(r.status < 2, r.stderr);
  return JSON.parse(r.stdout);
}

const mcp = async (blocks, config) => (await callTool({}, 'lint', { doc: { blocks }, ...(config ? { config } : {}) })).structuredContent.problems.filter((p) => p.rule === 'image-format');

test('a .bmp and a .heic image are named with the format to save them as; a .tiff web image and a ?query ending count; PNG, JPEG and WebP do not', async () => {
  const blocks = [image('img/settings.BMP'), image('img/IMG_0042.heic'), image('https://example.com/scan.tiff?v=2'), image('img/a.png'), image('img/b.jpg'), image('img/c.webp')];
  const problems = (await cli(blocks, { config: ON })).filter((p) => p.rule === 'image-format');
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0', '/blocks/1', '/blocks/2']);
  assert.match(problems[0].message, /^the image img\/settings\.BMP is BMP, which most mail apps and some browsers cannot show; save it as PNG for a screenshot, or WebP or JPEG for a photo$/);
  assert.match(problems[1].message, /^the image img\/IMG_0042\.heic is HEIC, .*save it as WebP or JPEG for a photo/);
  assert.match(problems[2].message, /is TIFF, .*save it as PNG for a scan or screenshot/);
  assert.equal(LINT_FIXABLE.has('image-format'), false);
});

test('off by default and with lint.imageFormat false; lint.severity off silences it', async () => {
  const blocks = [image('img/settings.bmp'), image(data('image/tiff', 10))];
  assert.deepEqual(ours(await cli(blocks)), []);
  assert.deepEqual(ours(await cli(blocks, { config: { lint: { imageFormat: false } } })), []);
  assert.deepEqual(ours(await cli(blocks, { config: { lint: { imageFormat: true, severity: { 'image-format': 'off' } } } })), []);
  assert.deepEqual(ours(lint(blocks)), []);
  assert.deepEqual(await mcp(blocks), []);
});

test('a 2 MB local GIF is flagged and a 200 KB one is not; a ../outside.gif path is not read; lint.maxGifKB moves the limit', async () => {
  const blocks = [image('img/big.gif'), image('img/small.gif'), image('../outside.gif'), image('https://example.com/huge.gif')];
  const files = { 'site/img/big.gif': 2048 * KB, 'site/img/small.gif': 200 * KB, 'outside.gif': 4096 * KB };
  const problems = (await cli(blocks, { config: ON, files })).filter((p) => p.rule === 'image-format');
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0']);
  assert.match(problems[0].message, /^the image img\/big\.gif is a GIF of 2048 KB, more than 1024 KB, .*make it a short video, or a smaller image$/);
  assert.deepEqual(ours(await cli(blocks, { config: { lint: { imageFormat: true, maxGifKB: 4096 } }, files })), []);
});

test('a data: image is judged by its MIME type and decoded size, in the CLI and in MCP lint alike', async () => {
  const blocks = [image(data('image/tiff', 10)), image(data('image/gif', 1100 * KB)), image(data('image/gif', 200 * KB)), image(data('image/png', 10)), image('img/settings.heif')];
  const want = ['/blocks/0', '/blocks/1', '/blocks/4'];
  const fromCli = (await cli(blocks, { config: ON })).filter((p) => p.rule === 'image-format');
  assert.deepEqual(fromCli.map((p) => p.path), want);
  assert.match(fromCli[0].message, /^the data: image is TIFF, /);
  assert.match(fromCli[1].message, /^the data: image is a GIF of 1100 KB, more than 1024 KB/);
  const fromMcp = await mcp(blocks, ON);
  assert.deepEqual(fromMcp.map(({ rule, path, message }) => ({ rule, path, message })), fromCli.map(({ rule, path, message }) => ({ rule, path, message })));
  assert.deepEqual((await mcp(blocks, { lint: { imageFormat: true, maxGifKB: 2000 } })).map((p) => p.path), ['/blocks/0', '/blocks/4']);
});

test('portable-doc.json refuses a lint.imageFormat that is not true or false and a lint.maxGifKB out of range', async () => {
  for (const [lint, pattern] of [[{ imageFormat: 'yes' }, /"lint\.imageFormat" must be true or false/], [{ maxGifKB: 49 }, /"lint\.maxGifKB" must be a whole number from 50 to 20000/], [{ maxGifKB: 20001 }, /"lint\.maxGifKB" must be a whole number/]]) {
    const r = await callTool({}, 'lint', { doc: { blocks: [] }, config: { lint } }).then(() => null, (e) => e);
    assert.ok(r, JSON.stringify(lint));
    assert.match(r.message, pattern);
  }
});
