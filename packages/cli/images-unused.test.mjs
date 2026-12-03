// SPDX-License-Identifier: Apache-2.0
// images --unused lists the image files under a folder that no doc under it references, largest first, and deletes nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-images-unused-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

let n = 0;
/** A fresh folder holding `files`: a doc as an object, raw text as a string, an image as its byte count. */
function folder(files) {
  const dir = path.join(tmp, `site-${n++}`);
  for (const [name, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof value === 'number' ? Buffer.alloc(value, 1) : typeof value === 'string' ? value : JSON.stringify(value));
  }
  return dir;
}

const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'the map', marks: [{ type: 'link', href }] }] });
const SITE = {
  'guide.json': { title: 'Guide', blocks: [{ type: 'figure', src: './img/hero.png', caption: 'Hero' }, linked('img/map.jpg')] },
  'img/hero.png': 300,
  'img/map.jpg': 200,
  'img/old.gif': 1500,
};

test('three images, two referenced (a figure and a link): only the third is listed, with its bytes; nothing is deleted', async () => {
  const dir = folder(SITE);
  const r = await call(['images', dir, '--unused']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `   1.5 KiB  ${path.join(dir, 'img', 'old.gif')}\n1 unused image file, 1.5 KiB in all; nothing deleted (git rm each to remove it)\n`);
  for (const name of ['img/hero.png', 'img/map.jpg', 'img/old.gif']) assert.ok(fs.existsSync(path.join(dir, name)), name);
});

test('--json rows are { file, bytes }, largest first', async () => {
  const dir = folder({ ...SITE, 'img/older.webp': 4000, 'img/oldest.svg': 10 });
  const r = await call(['images', dir, '--unused', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const at = (name) => path.join(dir, ...name.split('/'));
  assert.deepEqual(JSON.parse(r.stdout), [
    { file: at('img/older.webp'), bytes: 4000 },
    { file: at('img/old.gif'), bytes: 1500 },
    { file: at('img/oldest.svg'), bytes: 10 },
  ]);
});

test('an image in a subfolder referenced from a nested doc, by card media or a ../ src, is not listed', async () => {
  const dir = folder({
    'guide/setup.json': { blocks: [{ type: 'card', slots: { media: [{ src: './shots/step.png', alt: 'Step' }] } }, { type: 'image', src: '../logo.svg', alt: 'Logo' }] },
    'guide/shots/step.png': 50,
    'guide/shots/unused.avif': 60,
    'logo.svg': 70,
    'shots/step.png': 80,
  });
  const r = await call(['images', dir, '--unused', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((row) => path.relative(dir, row.file)), [path.join('shots', 'step.png'), path.join('guide', 'shots', 'unused.avif')]);
});

test('a field-image value, a #fragment and dot folders count as images does; a /path counts only with --root', async () => {
  const dir = folder({
    'a.json': { blocks: [{ type: 'field-image', label: 'Cover', value: '{"url":"./cover.webp"}' }, { type: 'image', src: './pic.png#zoom', alt: 'Pic' }, { type: 'image', src: '/abs.jpeg', alt: 'Abs' }] },
    'cover.webp': 5,
    'pic.png': 5,
    'abs.jpeg': 5,
    '.cache/hidden.png': 5,
  });
  assert.deepEqual(JSON.parse((await call(['images', dir, '--unused', '--json'])).stdout).map((row) => path.basename(row.file)), ['abs.jpeg']);
  const rooted = await call(['images', dir, '--unused', '--root', dir]);
  assert.equal(rooted.stdout, 'no unused image files\n');
});

test('a file that is not a doc is named and the run exits 2; --unused needs a folder and no other mode', async () => {
  const dir = folder({ ...SITE, 'broken.json': '{' });
  const r = await call(['images', dir, '--unused']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /broken\.json/);
  assert.match(r.stdout, /old\.gif/);
  for (const args of [[path.join(dir, 'guide.json'), '--unused'], [dir, '--unused', '--check'], [dir, '--unused', '--extract'], ['--unused']]) assert.equal((await call(['images', ...args])).status, 2, args.join(' '));
});
