// SPDX-License-Identifier: Apache-2.0
// import -o writes each data: URL image beside the doc, as Google Docs' Markdown export
// (![][image1] with [image1]: <data:image/png;base64,…>) and pasted screenshots carry them: a
// file named by its hash under <doc>-images/, the block's src that file with its width and height.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-data-images-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// Header bytes are all image-size.js reads: a PNG's signature and IHDR, a GIF's signature and size.
function png(width, height) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}
function gif(width, height) {
  const b = Buffer.alloc(13);
  b.write('GIF89a', 0, 'latin1');
  b.writeUInt16LE(width, 6);
  b.writeUInt16LE(height, 8);
  return b;
}
const b64 = (b) => b.toString('base64');
const images = (doc) => doc.blocks.filter((b) => b.type === 'image');

// Google Docs' form: references in the text, the data: definitions at the end; and one inline GIF.
const NOTE = [
  '# Notes', '', '![][image1]', '', 'Some words.', '', '![][image2]', '', `![chart](data:image/gif;base64,${b64(gif(5, 6))})`, '',
  `[image1]: <data:image/png;base64,${b64(png(3, 4))}>`, '', `[image2]: <data:image/png;base64,${b64(png(7, 8))}>`, '',
].join('\n');
const note = path.join(tmp, 'note.md');
fs.writeFileSync(note, NOTE);

test('import -o writes each data: image under doc-images/ once, and points its block there with its size', async () => {
  const out = path.join(tmp, 'one', 'doc.json');
  fs.mkdirSync(path.dirname(out));
  const r = await call(['import', note, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  const got = images(doc);
  assert.equal(got.length, 3, JSON.stringify(doc));
  for (const block of got) assert.match(block.src, /^\.\/doc-images\/[0-9a-f]{12}\.(png|gif)$/);
  assert.deepEqual(got.map((b) => [b.width, b.height]), [[3, 4], [7, 8], [5, 6]]);
  assert.equal(got[2].alt, 'chart');
  assert.deepEqual(fs.readFileSync(path.join(path.dirname(out), got[0].src)), png(3, 4));
  assert.deepEqual(fs.readFileSync(path.join(path.dirname(out), got[2].src)), gif(5, 6));
  assert.doesNotMatch(fs.readFileSync(out, 'utf8'), /data:/);
  const folder = path.join(path.dirname(out), 'doc-images');
  const before = fs.readdirSync(folder).sort().map((f) => [f, fs.statSync(path.join(folder, f)).mtimeMs]);
  assert.equal(before.length, 3);

  const again = await call(['import', note, '-o', out]);
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), doc);
  assert.deepEqual(fs.readdirSync(folder).sort().map((f) => [f, fs.statSync(path.join(folder, f)).mtimeMs]), before);
});

test('an svg data: image stays inline without --allow-svg, and is written out with it', async () => {
  const svg = `data:image/svg+xml;base64,${b64(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))}`;
  const file = path.join(tmp, 'svg.md');
  fs.writeFileSync(file, `![logo](${svg})\n`);
  const out = path.join(tmp, 'svg', 'pic.json');
  fs.mkdirSync(path.dirname(out));
  const r = await call(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(images(JSON.parse(fs.readFileSync(out, 'utf8')))[0].src, svg);
  assert.match(r.stderr, /data_image_kept at \/blocks\/0: .*--allow-svg/);
  assert.equal(fs.existsSync(path.join(path.dirname(out), 'pic-images')), false);

  const allowed = await call(['import', file, '-o', out, '--allow-svg']);
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.match(images(JSON.parse(fs.readFileSync(out, 'utf8')))[0].src, /^\.\/pic-images\/[0-9a-f]{12}\.svg$/);
});

test('a data: image that does not decode stays as written, with a notice', async () => {
  const file = path.join(tmp, 'broken.md');
  fs.writeFileSync(file, '![](data:image/png;base64,AAAA)\n');
  const out = path.join(tmp, 'broken.json');
  const r = await call(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(images(JSON.parse(fs.readFileSync(out, 'utf8')))[0].src, 'data:image/png;base64,AAAA');
  assert.match(r.stderr, /data_image_kept at \/blocks\/0: the data: image does not decode as a png image/);
});

test('without -o, or with --keep-data-images, they stay inline with one notice of their bytes', async () => {
  const r = await call(['import', note]);
  assert.equal(r.status, 0, r.stderr);
  const got = images(JSON.parse(r.stdout));
  assert.equal(got.length, 3);
  for (const block of got) assert.match(block.src, /^data:image\/(png|gif);base64,/);
  const bytes = got.reduce((sum, b) => sum + b.src.length, 0);
  assert.equal(r.stderr.split('data_images_inline').length - 1, 1, r.stderr);
  assert.ok(r.stderr.includes(`data_images_inline at /blocks/1: 3 data: images, ${bytes} bytes, kept in the doc`), r.stderr);

  const out = path.join(tmp, 'kept', 'doc.json');
  fs.mkdirSync(path.dirname(out));
  const kept = await call(['import', note, '-o', out, '--keep-data-images']);
  assert.equal(kept.status, 0, kept.stderr);
  assert.equal(images(JSON.parse(fs.readFileSync(out, 'utf8'))).filter((b) => b.src.startsWith('data:')).length, 3);
  assert.match(kept.stderr, /data_images_inline at \/blocks\/1: 3 data: images, \d+ bytes, kept in the doc by --keep-data-images/);
  assert.equal(fs.existsSync(path.join(path.dirname(out), 'doc-images')), false);
});

test('a folder import writes each note\'s images beside its doc, and --check agrees', async () => {
  const notes = path.join(tmp, 'notes');
  fs.mkdirSync(path.join(notes, 'sub'), { recursive: true });
  fs.copyFileSync(note, path.join(notes, 'sub', 'a.md'));
  const out = path.join(tmp, 'docs');
  const r = await call(['import', notes, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const got = images(JSON.parse(fs.readFileSync(path.join(out, 'sub', 'a.json'), 'utf8')));
  assert.equal(got.length, 3);
  for (const block of got) assert.ok(fs.existsSync(path.join(out, 'sub', block.src)), block.src);
  assert.equal(fs.readdirSync(path.join(out, 'sub', 'a-images')).length, 3);
  assert.equal((await call(['import', notes, '-o', out, '--check'])).status, 0);
});
