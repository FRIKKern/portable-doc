// SPDX-License-Identifier: Apache-2.0
// check's image-size: a local image whose declared width and height disagree with its file's shape, or
// that is declared over twice the file's width, is named with both sizes; images --fix sets the height
// to the file's ratio; a file outside the doc's folder is never read. Synthetic PNG headers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

// Each call runs the CLI from a temp folder with a .git in it, so the config search stops there.
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

// The first bytes of a PNG: its signature and an IHDR chunk with the width and height.
function png(width, height) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'ascii');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

const image = (src, width, height) => ({ type: 'image', src, alt: 'The harbour at dawn', width, height });

// docs/<name>.json for each doc, docs/harbour.png (400x300) beside them and outside.png (400x300) above them.
function repo(docs) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'image-size-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'docs', 'harbour.png'), png(400, 300));
  fs.writeFileSync(path.join(dir, 'outside.png'), png(400, 300));
  for (const [name, blocks] of Object.entries(docs)) fs.writeFileSync(path.join(dir, 'docs', `${name}.json`), JSON.stringify({ title: 'Harbour', blocks }));
  return dir;
}

const rows = (r) => JSON.parse(r.stdout).filter((p) => p.check === 'image-size');

test('a declared ratio off the file names both sizes; over twice its width is upscaled; a right size passes', async () => {
  const dir = repo({ square: [image('./harbour.png', 400, 400)], big: [image('harbour.png', 1000, 750)], fine: [image('./harbour.png', 200, 150)] });
  const r = await call(dir, ['check', 'docs', '--json']);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(rows(r).map((p) => [p.file, p.rule, p.path]), [
    ['docs/big.json', 'image-upscaled', '/blocks/0'],
    ['docs/square.json', 'image-ratio', '/blocks/0'],
  ]);
  const [big, square] = rows(r);
  assert.match(square.message, /declared 400x400, the file is 400x300/);
  assert.match(big.message, /declared 1000x750, the file is 400x300/);
  const text = await call(dir, ['check', 'docs/fine.json']);
  assert.equal(text.status, 0, text.stdout);
  assert.match(text.stdout, /^image-size: 0 problems$/m);
});

test('images --fix sets the height to keep the declared width at the file\'s ratio', async () => {
  const dir = repo({ square: [image('./harbour.png', 400, 400), image('./harbour.png', 200, 150)] });
  const file = path.join(dir, 'docs', 'square.json');
  const r = await call(dir, ['images', '--fix', file]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /height set to the file's ratio on 1 image/);
  const blocks = JSON.parse(fs.readFileSync(file, 'utf8')).blocks;
  assert.deepEqual(blocks.map((b) => [b.width, b.height]), [[400, 300], [200, 150]]);
  assert.equal((await call(dir, ['check', file, '--only', 'image-size'])).status, 0);
});

test('a ../ image outside the doc\'s folder is not read, and --skip image-size silences the check', async () => {
  const dir = repo({ out: [image('../outside.png', 400, 400)], square: [image('./harbour.png', 400, 400)] });
  const outside = await call(dir, ['check', 'docs/out.json', '--json']);
  assert.deepEqual(rows(outside), []);
  const fixed = await call(dir, ['images', '--fix', 'docs/out.json']);
  assert.equal(fixed.stdout, '');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'docs', 'out.json'), 'utf8')).blocks[0].height, 400);
  const skipped = await call(dir, ['check', 'docs', '--skip', 'image-size']);
  assert.doesNotMatch(skipped.stdout, /image-size|image-ratio/);
  const only = await call(dir, ['check', 'docs', '--only', 'image-size']);
  assert.equal(only.status, 1);
  assert.match(only.stdout, /docs\/square\.json: image-size image-ratio at \/blocks\/0: declared 400x400, the file is 400x300/);
});

test('a doc with no local image size prints no image-size count, unless --only names it', async () => {
  const dir = repo({ web: [image('https://example.com/harbour.png', 400, 400)] });
  assert.doesNotMatch((await call(dir, ['check', 'docs'])).stdout, /image-size/);
  assert.match((await call(dir, ['check', 'docs', '--only', 'image-size'])).stdout, /^image-size: 0 problems\n$/);
});
