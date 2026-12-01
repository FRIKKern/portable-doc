// images lists each image, --check names missing local files, --sizes reads PNG, JPEG, GIF and WebP headers, --write fills only empty sizes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { imageSize } from './image-size.js';
import { main } from './index.js';

async function call(args, stdin = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => stdin, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const u16be = (n) => [n >> 8, n & 0xff];
const u16le = (n) => [n & 0xff, n >> 8];
const u24le = (n) => [n & 0xff, (n >> 8) & 0xff, n >> 16];
const u32be = (n) => [n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));

const png = (w, h) => Buffer.from([0x89, ...ascii('PNG\r\n\x1a\n'), ...u32be(13), ...ascii('IHDR'), ...u32be(w), ...u32be(h), 8, 6, 0, 0, 0, 0, 0, 0, 0]);
const gif = (w, h) => Buffer.from([...ascii('GIF89a'), ...u16le(w), ...u16le(h), 0, 0, 0]);
// An APP0 (JFIF) segment first, then the baseline frame marker that holds the size.
const jpeg = (w, h) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...u16be(16), ...ascii('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xc0, ...u16be(17), 8, ...u16be(h), ...u16be(w), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
const riff = (chunk, body) => Buffer.from([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii(chunk), 0, 0, 0, 0, ...body, 0, 0, 0, 0]);
const webpX = (w, h) => riff('VP8X', [0, 0, 0, 0, ...u24le(w - 1), ...u24le(h - 1)]);
const webpLossy = (w, h) => riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...u16le(w), ...u16le(h)]);
const webpLossless = (w, h) => {
  const bits = ((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14);
  return riff('VP8L', [0x2f, bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, (bits >>> 24) & 0xff, 0, 0, 0, 0, 0]);
};

test('imageSize reads width and height from PNG, JPEG, GIF and WebP headers, and null from anything else', () => {
  assert.deepEqual(imageSize(png(640, 480)), { type: 'png', width: 640, height: 480 });
  assert.deepEqual(imageSize(jpeg(1200, 800)), { type: 'jpeg', width: 1200, height: 800 });
  assert.deepEqual(imageSize(gif(16, 9)), { type: 'gif', width: 16, height: 9 });
  assert.deepEqual(imageSize(webpX(300, 200)), { type: 'webp', width: 300, height: 200 });
  assert.deepEqual(imageSize(webpLossy(320, 240)), { type: 'webp', width: 320, height: 240 });
  assert.deepEqual(imageSize(webpLossless(100, 50)), { type: 'webp', width: 100, height: 50 });
  assert.equal(imageSize(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
  assert.equal(imageSize(png(640, 480).subarray(0, 20)), null);
  assert.equal(imageSize(Buffer.alloc(0)), null);
});

const image = (src, extra = {}) => ({ type: 'image', src, alt: path.basename(src), ...extra });

function site() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'images-'));
  fs.mkdirSync(path.join(dir, 'img'));
  fs.writeFileSync(path.join(dir, 'img', 'a.png'), png(640, 480));
  fs.writeFileSync(path.join(dir, 'img', 'b.jpg'), jpeg(1200, 800));
  fs.writeFileSync(path.join(dir, 'img', 'c.gif'), gif(16, 9));
  fs.writeFileSync(path.join(dir, 'img', 'd.webp'), webpX(300, 200));
  const blocks = [
    image('./img/a.png'),
    image('./img/b.jpg', { width: 10 }),
    { type: 'field-image', label: 'Cover', value: './img/c.gif' },
    { type: 'figure', caption: 'Map', child: image('img/d.webp') },
    image('./img/gone.png'),
    image('https://example.com/x.png'),
  ];
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify({ blocks }));
  return { dir, file: path.join(dir, 'doc.json') };
}

test('images lists each image, field-image and figure child with its src, alt, size and block path', async () => {
  const { dir, file } = site();
  const r = await call(['images', file]);
  assert.deepEqual([r.status, r.stderr], [0, '']);
  assert.equal(
    r.stdout,
    './img/a.png  a.png  (no size)  /blocks/0\n' +
      './img/b.jpg  b.jpg  10x?  /blocks/1\n' +
      './img/c.gif  Cover  (no size)  /blocks/2\n' +
      'img/d.webp  d.webp  (no size)  /blocks/3/child\n' +
      './img/gone.png  gone.png  (no size)  /blocks/4\n' +
      'https://example.com/x.png  x.png  (no size)  /blocks/5\n',
  );
  const none = await call(['images', '-'], JSON.stringify([{ type: 'paragraph', text: 'Hi' }]));
  assert.deepEqual([none.status, none.stdout], [0, '<stdin>: no images\n']);
  fs.rmSync(dir, { recursive: true });
});

test('images --check exits 1 naming each local src whose file is missing; URLs are skipped', async () => {
  const { dir, file } = site();
  const r = await call(['images', '--check', dir]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, `${file}: missing ./img/gone.png at /blocks/4\n5 local images checked, 1 missing; 1 other image skipped (URLs, /paths, data:)\n`);
  const json = JSON.parse((await call(['images', '--check', '--json', file])).stdout);
  assert.deepEqual(json, { missing: [{ file, src: './img/gone.png', path: '/blocks/4' }], checked: 5, skipped: 1 });
  fs.unlinkSync(path.join(dir, 'doc.json'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify([image('/img/a.png')]));
  assert.equal((await call(['images', '--check', file, '--root', dir])).status, 0);
  fs.rmSync(dir, { recursive: true });
});

test('images --sizes reads each local file; --sizes --write fills only blocks with no width and height', async () => {
  const { dir, file } = site();
  const rows = JSON.parse((await call(['images', '--sizes', '--json', file])).stdout);
  assert.deepEqual(
    rows.map((r) => [r.path, r.width, r.height, r.fileWidth, r.fileHeight]),
    [
      ['/blocks/0', null, null, 640, 480],
      ['/blocks/1', 10, null, 1200, 800],
      ['/blocks/2', null, null, 16, 9],
      ['/blocks/3/child', null, null, 300, 200],
      ['/blocks/4', null, null, null, null],
      ['/blocks/5', null, null, null, null],
    ],
  );
  const w = await call(['images', '--sizes', '--write', file]);
  assert.deepEqual([w.status, w.stdout, w.stderr], [0, `${file}: width and height set on 2 images\n`, '']);
  const blocks = JSON.parse(fs.readFileSync(file, 'utf8')).blocks;
  assert.deepEqual([blocks[0].width, blocks[0].height], [640, 480]);
  assert.deepEqual([blocks[1].width, blocks[1].height], [10, undefined]);
  assert.deepEqual([blocks[2].width, blocks[2].height], [undefined, undefined]);
  assert.deepEqual([blocks[3].child.width, blocks[3].child.height], [300, 200]);
  assert.deepEqual([blocks[4].width, blocks[5].width], [undefined, undefined]);
  const again = await call(['images', '--sizes', '--write', file]);
  assert.deepEqual([again.status, again.stdout], [0, '']);
  assert.equal((await call(['images', '--write', file])).status, 2);
  assert.equal((await call(['images', '--check', '--sizes', file])).status, 2);
  fs.rmSync(dir, { recursive: true });
});
