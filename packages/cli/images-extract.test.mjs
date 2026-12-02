// SPDX-License-Identifier: Apache-2.0
// images --extract moves a doc's data:image srcs into files beside it, each picture written once,
// and with --write points each image at its file with its size; without --write nothing changes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-images-extract-'));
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
  return b;
}
function gif(width, height) {
  const b = Buffer.alloc(16);
  b.write('GIF89a', 0, 'latin1');
  b.writeUInt16LE(width, 6);
  b.writeUInt16LE(height, 8);
  return b;
}
const uri = (type, b) => `data:image/${type};base64,${b.toString('base64')}`;
const PNG = uri('png', png(2, 3));
const GIF = uri('gif', gif(6, 7));
const SVG = uri('svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'));
const BAD = 'data:image/png;base64,not*base64';

const docAt = (name, blocks) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, `${JSON.stringify({ title: 'Pictures', blocks }, null, 2)}\n`);
  return file;
};

test('two copies of a png and a gif: without --write nothing changes, with --write two files and all three pointed at them with their size', async () => {
  const file = docAt('guide.json', [
    { id: 'a', type: 'image', src: PNG, alt: 'first' },
    { id: 's', type: 'section', blocks: [{ id: 'b', type: 'image', src: PNG, alt: 'again' }] },
    { id: 'c', type: 'figure', src: GIF, caption: 'a gif' },
  ]);
  const before = fs.readFileSync(file, 'utf8');
  const dry = await call(['images', '--extract', file]);
  assert.deepEqual([dry.status, dry.stderr], [0, '']);
  assert.match(dry.stdout, /would move 3 images to 2 files in guide-images\/ \(--write to do it\)/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  assert.equal(fs.existsSync(path.join(tmp, 'guide-images')), false);

  const w = await call(['images', '--extract', '--write', file]);
  assert.deepEqual([w.status, w.stderr, w.stdout], [0, '', `${file}: moved 3 images to 2 files in guide-images/\n`]);
  const written = fs.readdirSync(path.join(tmp, 'guide-images')).sort();
  assert.equal(written.length, 2);
  assert.match(written[0], /^[0-9a-f]{12}\.(png|gif)$/);
  const [a, s, c] = JSON.parse(fs.readFileSync(file, 'utf8')).blocks;
  const b = s.blocks[0];
  assert.match(a.src, /^\.\/guide-images\/[0-9a-f]{12}\.png$/);
  assert.equal(b.src, a.src);
  assert.match(c.src, /^\.\/guide-images\/[0-9a-f]{12}\.gif$/);
  assert.deepEqual([a.width, a.height, b.width, b.height, c.width, c.height], [2, 3, 2, 3, 6, 7]);
  assert.deepEqual(fs.readFileSync(path.join(tmp, a.src)), png(2, 3));
  assert.deepEqual(fs.readFileSync(path.join(tmp, c.src)), gif(6, 7));
  // The files on disk now: --check finds each one.
  assert.equal((await call(['images', '--check', file])).status, 0);
});

test('an svg stays without --allow-svg, and a bad base64 one stays, each with its message', async () => {
  const file = docAt('kept.json', [
    { id: 'v', type: 'image', src: SVG, alt: 'drawing' },
    { id: 'x', type: 'image', src: BAD, alt: 'broken' },
  ]);
  const before = fs.readFileSync(file, 'utf8');
  const r = await call(['images', '--extract', '--write', file]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /kept\.json: \/blocks\/0: an svg can carry script: left in the doc; --allow-svg writes it as a file/);
  assert.match(r.stderr, /kept\.json: \/blocks\/1: not a base64 png, jpeg, gif, webp or svg: left in the doc as written/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);

  const svg = await call(['images', '--extract', '--write', '--allow-svg', file]);
  assert.equal(svg.status, 1);
  const [v, x] = JSON.parse(fs.readFileSync(file, 'utf8')).blocks;
  assert.match(v.src, /^\.\/kept-images\/[0-9a-f]{12}\.svg$/);
  assert.equal(x.src, BAD);
});

test('--extract needs files, and goes with neither --check, --sizes nor --json', async () => {
  const file = docAt('usage.json', [{ id: 'a', type: 'image', src: PNG }]);
  for (const args of [['--extract'], ['--extract', '-'], ['--extract', '--sizes', file], ['--extract', '--json', file], ['--allow-svg', file]]) {
    assert.equal((await call(['images', ...args])).status, 2, args.join(' '));
  }
});
