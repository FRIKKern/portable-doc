// SPDX-License-Identifier: Apache-2.0
// import writes data: images (Google Docs' reference form, a pasted screenshot) as files beside the
// -o doc, named by their bytes, and points each image block there with its size.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-data-images-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// Header bytes image-size.js reads: a PNG's IHDR and a GIF's screen size.
function png(width, height) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b.toString('base64');
}
function gif(width, height) {
  const b = Buffer.alloc(16);
  b.write('GIF89a', 0, 'latin1');
  b.writeUInt16LE(width, 6);
  b.writeUInt16LE(height, 8);
  return b.toString('base64');
}
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>').toString('base64');

// As Google Docs' Download as Markdown writes it, plus a pasted GIF inline.
const GOOGLE = `# Notes

![][image1]

Between the pictures.

![][image2]

![a gif](data:image/gif;base64,${gif(6, 7)})

[image1]: <data:image/png;base64,${png(2, 3)}>

[image2]: <data:image/png;base64,${png(4, 5)}>
`;

const note = (name, text) => {
  const file = path.join(tmp, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
const images = (doc) => doc.blocks.filter((b) => b.type === 'image');
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

test('Google Docs references and an inline data: GIF import with -o as three image blocks on files under doc-images/, written once', async () => {
  const file = note('google/note.md', GOOGLE);
  const out = path.join(tmp, 'google', 'doc.json');
  const r = await call(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const doc = json(out);
  assert.doesNotMatch(JSON.stringify(doc), /data:/);
  const got = images(doc);
  assert.equal(got.length, 3);
  assert.deepEqual(got.map((b) => [b.width, b.height]), [[2, 3], [4, 5], [6, 7]]);
  for (const b of got) assert.match(b.src, /^\.\/doc-images\/[0-9a-f]{12}\.(?:png|gif)$/);
  assert.equal(got[2].alt, 'a gif');
  assert.ok(got[2].src.endsWith('.gif'));
  const folder = path.join(tmp, 'google', 'doc-images');
  const names = fs.readdirSync(folder).sort();
  assert.deepEqual(names, got.map((b) => path.basename(b.src)).sort());
  assert.deepEqual(fs.readFileSync(path.join(folder, path.basename(got[0].src))), Buffer.from(png(2, 3), 'base64'));

  const times = names.map((n) => fs.statSync(path.join(folder, n)).mtimeMs);
  const again = await call(['import', file, '-o', out]);
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(json(out), doc, 'a second import writes the same doc');
  assert.deepEqual(fs.readdirSync(folder).sort(), names, 'and no new file');
  assert.deepEqual(names.map((n) => fs.statSync(path.join(folder, n)).mtimeMs), times, 'nor any file again');
});

test('an SVG data: image stays in the doc with a notice, unless --allow-svg', async () => {
  const file = note('svg/note.md', `![logo](data:image/svg+xml;base64,${SVG})\n`);
  const out = path.join(tmp, 'svg', 'doc.json');
  const r = await call(['import', file, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stdout);
  const kept = images(json(out));
  assert.equal(kept.length, 1);
  assert.equal(kept[0].src, `data:image/svg+xml;base64,${SVG}`);
  assert.deepEqual(JSON.parse(r.stdout).notices.map((n) => [n.code, n.path]), [['data_image_kept', '/blocks/0']]);
  assert.equal(fs.existsSync(path.join(tmp, 'svg', 'doc-images')), false);

  const allowed = await call(['import', file, '-o', out, '--allow-svg']);
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.match(images(json(out))[0].src, /^\.\/doc-images\/[0-9a-f]{12}\.svg$/);
});

test('without -o, or with --keep-data-images, the images stay in the doc with one notice of their bytes', async () => {
  const file = note('inline/note.md', GOOGLE);
  const r = await call(['import', file, '--json']);
  assert.equal(r.status, 0, r.stdout);
  const { doc, notices } = JSON.parse(r.stdout);
  const got = images(doc);
  assert.equal(got.length, 3);
  for (const b of got) assert.match(b.src, /^data:image\/(?:png|gif);base64,/);
  const inline = notices.filter((n) => n.code === 'data_images_inline');
  assert.equal(inline.length, 1);
  assert.equal(inline[0].images, 3);
  assert.equal(inline[0].bytes, got.reduce((n, b) => n + b.src.length, 0));

  const out = path.join(tmp, 'inline', 'doc.json');
  const kept = await call(['import', file, '-o', out, '--keep-data-images']);
  assert.equal(kept.status, 0, kept.stderr);
  assert.match(kept.stderr, /data_images_inline/);
  assert.equal(images(json(out)).length, 3);
  assert.equal(fs.existsSync(path.join(tmp, 'inline', 'doc-images')), false);
});

test('a data: image that does not decode stays as written, with a notice', async () => {
  const file = note('broken/note.md', '![](data:image/png;base64,AAAA)\n');
  const out = path.join(tmp, 'broken', 'doc.json');
  const r = await call(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(images(json(out))[0].src, 'data:image/png;base64,AAAA');
  assert.match(r.stderr, /data_image_kept at \/blocks\/0: does not decode/);
});

test('a folder import writes each note\'s images beside its doc', async () => {
  note('folder/in/a.md', GOOGLE);
  const out = path.join(tmp, 'folder', 'out');
  const r = await call(['import', path.join(tmp, 'folder', 'in'), '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const got = images(json(path.join(out, 'a.json')));
  assert.equal(got.length, 3);
  for (const b of got) assert.ok(fs.existsSync(path.join(out, b.src)), b.src);
  assert.ok(got.every((b) => b.src.startsWith('./a-images/')));
  const check = await call(['import', path.join(tmp, 'folder', 'in'), '-o', out, '--check']);
  assert.equal(check.status, 0, check.stdout + check.stderr);
});
