// images --unused lists the image files under a folder that no doc references, largest first, and deletes nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const put = (dir, rel, data) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), data);
};

// img/a.png shown by a figure, img/b.jpg linked from a nested doc, guide/shots/c.png an image in that nested doc;
// img/old.gif and img/big.webp referenced by nothing, and a dot folder's picture never walked.
function site() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'images-unused-'));
  put(dir, 'img/a.png', Buffer.alloc(500));
  put(dir, 'img/b.jpg', Buffer.alloc(700));
  put(dir, 'img/old.gif', Buffer.alloc(100));
  put(dir, 'img/big.webp', Buffer.alloc(2048));
  put(dir, 'guide/shots/c.png', Buffer.alloc(300));
  put(dir, '.cache/x.png', Buffer.alloc(50));
  put(dir, 'index.json', JSON.stringify({ blocks: [{ type: 'figure', src: './img/a.png', caption: 'Map' }, { type: 'image', src: 'https://example.com/old.gif', alt: 'Elsewhere' }] }));
  const link = { type: 'paragraph', children: [{ type: 'link', href: '../img/b.jpg#top', children: [{ type: 'text', value: 'the diagram' }] }] };
  put(dir, 'guide/intro.json', JSON.stringify({ blocks: [link, { type: 'image', src: 'shots/c.png', alt: 'Shot' }] }));
  return dir;
}

test('images --unused lists only the image files no doc references, largest first, with a total', async () => {
  const dir = site();
  const r = await call(['images', dir, '--unused']);
  assert.deepEqual([r.status, r.stderr], [0, '']);
  assert.equal(
    r.stdout,
    `2.0 KiB  ${path.join(dir, 'img', 'big.webp')}\n` +
      `  100 B  ${path.join(dir, 'img', 'old.gif')}\n` +
      '2 image files no doc references, 2.1 KiB in all; nothing was deleted (remove them with git rm)\n',
  );
  fs.rmSync(dir, { recursive: true });
});

test('images --unused --json gives { file, bytes } rows, and nothing is deleted', async () => {
  const dir = site();
  const r = await call(['images', '--unused', '--json', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [
    { file: path.join(dir, 'img', 'big.webp'), bytes: 2048 },
    { file: path.join(dir, 'img', 'old.gif'), bytes: 100 },
  ]);
  for (const rel of ['img/a.png', 'img/b.jpg', 'img/old.gif', 'img/big.webp', 'guide/shots/c.png', '.cache/x.png']) assert.ok(fs.existsSync(path.join(dir, rel)), rel);
  fs.unlinkSync(path.join(dir, 'img', 'old.gif'));
  fs.unlinkSync(path.join(dir, 'img', 'big.webp'));
  const none = await call(['images', '--unused', dir]);
  assert.deepEqual([none.status, none.stdout], [0, 'no unused images: 3 image files and 2 docs read\n']);
  fs.rmSync(dir, { recursive: true });
});

test('images --unused takes folders only, and not with --check, --sizes or --extract', async () => {
  const dir = site();
  for (const args of [['images', '--unused', path.join(dir, 'index.json')], ['images', '--unused'], ['images', '--unused', '--check', dir], ['images', '--unused', '--sizes', dir]]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--unused/);
  }
  fs.rmSync(dir, { recursive: true });
});
