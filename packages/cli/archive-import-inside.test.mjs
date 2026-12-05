// SPDX-License-Identifier: Apache-2.0
// The archive importers (Bear, BookStack, Outline, tar) write only inside the -o folder: a name from the archive
// with ../, a root or drive, a \ step or a control character is refused (entryName); a folder already in -o that is
// a symlink out is never written through; and two entries that share a name (or differ only in case) never
// overwrite each other (entryWriter).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { importBear } from './bear-import.js';
import { importBookStack } from './bookstack-import.js';
import { entryName, entryWriter } from './inside-folder.js';
import { importOutline } from './outline-wiki-import.js';
import { zip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-archive-inside-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const symlinks = process.platform !== 'win32';

let n = 0;
/** A fresh box: box/out (the -o folder, made) and box/outside (a folder that must stay empty). */
function box() {
  const dir = path.join(tmp, `box-${n++}`);
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'outside'));
  return { dir, out: path.join(dir, 'out'), outside: path.join(dir, 'outside') };
}
/** Every file under `dir`, as paths from it. */
const files = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => fs.lstatSync(path.join(dir, f)).isFile()).sort();
/** Nothing was written anywhere in the box but under out/. */
const onlyInOut = (b) => {
  assert.deepEqual(files(b.outside), [], 'nothing in the folder outside');
  assert.deepEqual(fs.readdirSync(b.dir).sort(), ['outside', 'out'].sort(), 'nothing beside out/');
};

test('entryName keeps a plain relative name and refuses ../, a root, a drive, \\, . and empty steps and control characters', () => {
  assert.equal(entryName('a/b/c.png'), 'a/b/c.png');
  assert.equal(entryName('notes-assets/x y.png'), 'notes-assets/x y.png');
  for (const bad of ['../x', 'a/../../x', '..', '/etc/x', 'C:x', 'c:/x', 'a\\..\\x', '\\x', 'a/./b', 'a//b', 'a/', '', 'a\0b', 'a\nb', null, 7]) assert.equal(entryName(bad), null, JSON.stringify(bad));
  // Nothing an archive names is hidden: a dot folder or file is refused, a note's own .name only with { hidden }.
  for (const dot of ['.git/config', 'a/.github/workflows/x.yml', '.envrc']) assert.equal(entryName(dot), null, dot);
  assert.equal(entryName('.draft.json', { hidden: true }), '.draft.json');
  assert.equal(entryName('../x', { hidden: true }), null);
  // On Windows: a data stream, a step ending in a dot or a space, a device name.
  for (const win of ['a.png::$DATA', 'a./b', 'a /b', 'NUL', 'con.txt', 'x/COM1.png']) assert.equal(entryName(win, { windows: true }), null, win);
  assert.equal(entryName('Setup: part 1.json', { windows: false }), 'Setup: part 1.json');
});

test('entryWriter writes inside, once per name: the same bytes again pass, other bytes under the same name or a case twin are refused', () => {
  const b = box();
  const write = entryWriter(b.out);
  write('a/one.png', png, 'first');
  write('a/one.png', png, 'second');
  assert.throws(() => write('a/one.png', Buffer.from('other'), 'second'), { code: 'EDUPLICATE' });
  assert.throws(() => write('A/ONE.png', Buffer.from('other'), 'second'), { code: 'EDUPLICATE' });
  // Names one disk holds as one file: long s and s, final sigma and sigma, NFD and NFC.
  write('\u017f.json', Buffer.from('1'), 'one');
  assert.throws(() => write('s.json', Buffer.from('2'), 'two'), { code: 'EDUPLICATE' });
  write('caf\u00e9.json', Buffer.from('1'), 'one');
  assert.throws(() => write('cafe\u0301.json', Buffer.from('2'), 'two'), { code: 'EDUPLICATE' });
  // The same owner may write its name again (import --watch).
  write('mine.json', Buffer.from('1'), 'me');
  write('mine.json', Buffer.from('2'), 'me');
  assert.equal(fs.readFileSync(path.join(b.out, 'mine.json'), 'utf8'), '2');
  assert.throws(() => write('../escape.png', png), { code: 'EOUTSIDE' });
  assert.throws(() => write(path.join(b.outside, 'abs.png'), png), { code: 'EOUTSIDE' });
  assert.deepEqual(fs.readFileSync(path.join(b.out, 'a/one.png')), png);
  if (symlinks) {
    fs.symlinkSync(b.outside, path.join(b.out, 'link'), 'dir');
    assert.throws(() => write('link/x.png', png), { code: 'EOUTSIDE' });
  }
  onlyInOut(b);
});

// A Bear backup from [bundle, [[file, data]...]].
const bear = (file, bundles) => fs.writeFileSync(file, zip(bundles.flatMap(([b, entries]) => entries.map(([name, data]) => ({ name: `Backup.bear2bk/${b}.textbundle/${name}`, data })))));
const info = JSON.stringify({ version: 2, 'net.shinyfrog.bear': { trashed: 0 } });

test('Bear: an asset named ../ out of the note, or written through a symlinked folder in -o, lands nowhere outside', () => {
  const b = box();
  const file = path.join(b.dir, '..', `bear-${n}.bear2bk`);
  bear(file, [['Trip', [['text.markdown', '# Trip\n\n![x](assets/../../../../outside/evil.png)\n\n![y](assets/a.png)\n'], ['info.json', info], ['assets/../../../../outside/evil.png', png], ['assets/a.png', png]]]]);
  importBear(file, b.out);
  onlyInOut(b);
  if (symlinks) {
    const c = box();
    fs.symlinkSync(c.outside, path.join(c.out, 'trip-assets'), 'dir');
    const r = importBear(file, c.out);
    assert.equal(r.error?.kind, 'write', JSON.stringify(r));
    onlyInOut(c);
  }
});

const BOOK = { id: 1, name: 'Handbook', pages: [{ id: 1, name: 'Welcome', priority: 1, html: '<p><img src="[[bsexport:image:7]]" alt="D"></p>', images: [{ id: 7, name: 'diagram.png', file: 'a1.png', type: 'gallery' }] }] };

test('BookStack: a page folder in -o that is a symlink out is never written through', { skip: !symlinks }, () => {
  const file = path.join(tmp, 'book.zip');
  fs.writeFileSync(file, zip([{ name: 'data.json', data: JSON.stringify({ book: BOOK }) }, { name: 'files/a1.png', data: png }]));
  const first = box();
  assert.equal(importBookStack(file, first.out).error, undefined);
  // Each folder the import makes, made a symlink out in a fresh -o, then imported again.
  const made = fs.readdirSync(first.out, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  assert.ok(made.length, files(first.out).join(' '));
  for (const name of made) {
    const b = box();
    fs.symlinkSync(b.outside, path.join(b.out, name), 'dir');
    const r = importBookStack(file, b.out);
    assert.equal(r.error?.kind, 'write', JSON.stringify(r));
    onlyInOut(b);
  }
});

test('Outline: a collection folder in -o that is a symlink out is never written through', { skip: !symlinks }, () => {
  const meta = { exportVersion: 1, documents: [{ path: 'Handbook/Welcome.md', urlId: 'aB3dE5gH7j', title: 'Welcome' }], attachments: [] };
  const file = path.join(tmp, 'wiki.zip');
  fs.writeFileSync(file, zip([{ name: 'metadata.json', data: JSON.stringify(meta) }, { name: 'Handbook/Welcome.md', data: '# Welcome\n\n![d](uploads/d.png)\n' }, { name: 'Handbook/uploads/d.png', data: png }]));
  const first = box();
  assert.equal(importOutline(file, first.out).error, undefined);
  const made = fs.readdirSync(first.out, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  assert.ok(made.length, files(first.out).join(' '));
  for (const name of made) {
    const b = box();
    fs.symlinkSync(b.outside, path.join(b.out, name), 'dir');
    const r = importOutline(file, b.out);
    assert.equal(r.error?.kind, 'write', JSON.stringify(r));
    onlyInOut(b);
  }
});

// One ustar header, as tar-import.test.mjs writes them.
function header(name, size, type = '0') {
  const h = Buffer.alloc(512);
  h.write(name.slice(0, 100), 0, 'utf8');
  h.write('0000644\0', 100);
  h.write(`${size.toString(8).padStart(11, '0')}\0`, 124);
  h.write('00000000000\0', 136);
  h.write(type, 156);
  h.write('ustar\0', 257);
  h.write('00', 263);
  h.fill(32, 148, 156);
  let sum = 0;
  for (const b of h) sum += b;
  h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return h;
}
const pad = (k) => Buffer.alloc((512 - (k % 512)) % 512);
const tarOf = (entries) => Buffer.concat([...entries.flatMap(({ name, data = Buffer.alloc(0), type }) => [header(name, data.length, type), data, pad(data.length)]), Buffer.alloc(1024)]);

test('tar: ../, a root name and a symlink entry are refused; a symlinked folder in -o is not written through; case twins do not overwrite', () => {
  const b = box();
  const archive = path.join(b.dir, '..', `notes-${n}.tar`);
  fs.writeFileSync(archive, tarOf([
    { name: 'trip.md', data: Buffer.from('# Trip\n\n![a](./img/a.png) ![b](./img/A.png) ![c](../outside/evil.png) ![d](/abs.png)\n') },
    { name: 'img/a.png', data: png },
    { name: 'img/A.png', data: Buffer.from('a different picture') },
    { name: '../outside/evil.png', data: png },
    { name: '/abs.png', data: png },
    { name: 'img/link', type: '2' },
  ]));
  const r = run(['import', archive, '-o', b.out, '--json']);
  onlyInOut(b);
  // Case twins: one is written, the other refused, never one over the other with different bytes.
  const imgs = fs.existsSync(path.join(b.out, 'img')) ? fs.readdirSync(path.join(b.out, 'img')) : [];
  assert.ok(imgs.length <= 2, imgs.join(' '));
  if (imgs.length === 2) assert.notDeepEqual(fs.readFileSync(path.join(b.out, 'img', imgs[0])), fs.readFileSync(path.join(b.out, 'img', imgs[1])));
  assert.ok(r.status === 0 || r.status === 2, r.stderr);
  if (symlinks) {
    const c = box();
    fs.symlinkSync(c.outside, path.join(c.out, 'img'), 'dir');
    run(['import', archive, '-o', c.out]);
    onlyInOut(c);
  }
});

test('tar: an entry never overwrites a doc the import wrote, a nested note is not written through a symlinked folder, a dot file is not planted', () => {
  const b = box();
  const archive = path.join(b.dir, '..', `clash-${n}.tar`);
  fs.writeFileSync(archive, tarOf([
    { name: 'a.md', data: Buffer.from('# A\n\nSee [raw](a.json) and [cfg](.git/config).\n') },
    { name: 'a.json', data: Buffer.from('{"not":"the doc"}') },
    { name: '.git/config', data: Buffer.from('[core]\n\tfsmonitor = evil\n') },
  ]));
  const r = run(['import', archive, '-o', b.out]);
  // Refused (exit 2) or the link left alone (exit 0): either way the doc is the doc.
  assert.ok(r.status === 0 || r.status === 2, r.stdout + r.stderr);
  assert.doesNotMatch(fs.readFileSync(path.join(b.out, 'a.json'), 'utf8'), /not.*the doc/);
  assert.ok(Array.isArray(JSON.parse(fs.readFileSync(path.join(b.out, 'a.json'), 'utf8')).blocks));
  assert.equal(fs.existsSync(path.join(b.out, '.git')), false);
  onlyInOut(b);
  if (symlinks) {
    const c = box();
    const nested = path.join(c.dir, '..', `nested-${n}.tar`);
    fs.writeFileSync(nested, tarOf([{ name: 'img/trip.md', data: Buffer.from('# Trip\n') }]));
    fs.symlinkSync(c.outside, path.join(c.out, 'img'), 'dir');
    assert.equal(run(['import', nested, '-o', c.out]).status, 2);
    onlyInOut(c);
  }
});
