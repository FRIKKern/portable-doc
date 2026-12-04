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

const at = (dir, name) => path.join(dir, ...name.split('/'));
const unusedOf = async (dir, ...more) => JSON.parse((await call(['images', dir, '--unused', '--json', ...more])).stdout).map((row) => path.relative(dir, row.file).split(path.sep).join('/'));
const FOUR = {
  'guide.json': { blocks: [{ type: 'image', src: './a.png', alt: 'A' }, linked('b.jpg')] },
  'a.png': 10,
  'b.jpg': 20,
  'c.gif': 2048,
  'shots/d.webp': 1024,
};

test('four images, two referenced: the other two are listed with their sizes and the total', async () => {
  const dir = folder(FOUR);
  const r = await call(['images', dir, '--unused']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `   2.0 KiB  ${at(dir, 'c.gif')}\n   1.0 KiB  ${at(dir, 'shots/d.webp')}\n2 unused image files, 3.0 KiB in all; nothing deleted (git rm each to remove it)\n`);
});

test("portable-doc.json's images.keep glob keeps a file off the list, and images.extensions adds an ending", async () => {
  const dir = folder({ ...FOUR, 'brand.psd': 5, 'portable-doc.json': { images: { keep: ['shots/**'], extensions: ['psd'] } } });
  assert.deepEqual(await unusedOf(dir), ['c.gif', 'brand.psd']);
});

test('an attachment a doc links to, embeds or lists as a data file is not listed; one nothing names is', async () => {
  const dir = folder({
    'guide.json': { blocks: [linked('./files/report.pdf'), { type: 'embed', target: './talk.mp4' }, { id: 'sales', type: 'chart', kind: 'line', query: { src: 'data/sales.csv' }, series: [] }] },
    'portable-doc.json': { images: { extensions: ['.CSV'] } },
    'data/sales.csv': 'month,total\n',
    'data/old.csv': 'month,total\n',
    'files/report.pdf': 30,
    'talk.mp4': 40,
    'files/old.zip': 50,
    'bundle/manifest.json': { bundle: 1, doc: 'doc.json', entries: [{ name: 'img/pic.png', bytes: 1, sha256: 'x' }] },
    'bundle/doc.json': { blocks: [] },
    'bundle/img/pic.png': 1,
  });
  assert.deepEqual(await unusedOf(dir), ['files/old.zip', 'data/old.csv']);
});

test('a file only an excluded doc references is listed with a note, and --delete keeps it', async () => {
  const dir = folder({ 'portable-doc.json': { exclude: ['drafts/**'] }, 'drafts/wip.json': { blocks: [{ type: 'image', src: '../wip.png', alt: 'WIP' }] }, 'wip.png': 7, 'old.png': 8 });
  const r = await call(['images', dir, '--unused']);
  assert.match(r.stdout, new RegExp(`wip\\.png  \\(referenced only by .*wip\\.json, which portable-doc\\.json excludes\\)\\n`));
  assert.equal((await call(['images', dir, '--unused', '--delete'])).status, 0);
  assert.deepEqual([fs.existsSync(at(dir, 'wip.png')), fs.existsSync(at(dir, 'old.png'))], [true, false]);
});

test('--delete without an earlier --unused run or --yes refuses; after the run, or with --yes, it removes exactly the listed files', async () => {
  const left = (dir) => ['a.png', 'b.jpg', 'c.gif', 'shots/d.webp'].filter((name) => fs.existsSync(at(dir, name)));
  const dir = folder(FOUR);
  const refused = await call(['images', dir, '--unused', '--delete']);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /exact list the last --unused run printed/);
  assert.deepEqual(left(dir), ['a.png', 'b.jpg', 'c.gif', 'shots/d.webp']);
  await call(['images', dir, '--unused']);
  fs.writeFileSync(at(dir, 'new.png'), 'x');
  assert.equal((await call(['images', dir, '--unused', '--delete'])).status, 2, 'the list changed since the run');
  fs.unlinkSync(at(dir, 'new.png'));
  const r = await call(['images', dir, '--unused', '--delete']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `removed ${at(dir, 'c.gif')}\nremoved ${at(dir, 'shots/d.webp')}\n2 unused files removed, 3.0 KiB in all\n`);
  assert.deepEqual(left(dir), ['a.png', 'b.jpg']);
  const other = folder(FOUR);
  const yes = await call(['images', other, '--unused', '--delete', '--yes', '--json']);
  assert.equal(yes.status, 0, yes.stderr);
  assert.deepEqual(JSON.parse(yes.stdout), [{ file: at(other, 'c.gif'), bytes: 2048 }, { file: at(other, 'shots/d.webp'), bytes: 1024 }]);
  assert.deepEqual(left(other), ['a.png', 'b.jpg']);
  for (const args of [[dir, '--delete'], [dir, '--unused', '--yes']]) assert.equal((await call(['images', ...args])).status, 2, args.join(' '));
});

test('--delete removes nothing while a doc cannot be read', async () => {
  const dir = folder({ ...FOUR, 'broken.json': '{' });
  assert.equal((await call(['images', dir, '--unused', '--delete', '--yes'])).status, 2);
  assert.ok(fs.existsSync(at(dir, 'c.gif')));
});

test('a symbolic link to a file or folder outside the folder is not followed, listed or removed', async () => {
  const away = folder({ 'far.png': 9, 'pics/deep.png': 9 });
  const dir = folder({ 'guide.json': { blocks: [] }, 'own.png': 3 });
  fs.symlinkSync(at(away, 'far.png'), at(dir, 'link.png'));
  fs.symlinkSync(at(away, 'pics'), at(dir, 'pics'));
  assert.deepEqual(await unusedOf(dir), ['own.png']);
  assert.equal((await call(['images', dir, '--unused', '--delete', '--yes'])).status, 0);
  assert.deepEqual([fs.existsSync(at(away, 'far.png')), fs.existsSync(at(away, 'pics/deep.png')), fs.lstatSync(at(dir, 'link.png')).isSymbolicLink(), fs.existsSync(at(dir, 'own.png'))], [true, true, true, false]);
});
