import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readTarArchive } from './tar-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-tar-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// One ustar header: `size` bytes follow it, `type` its type flag ('0' a file, '2' a symlink, '5' a folder).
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
const pad = (n) => Buffer.alloc((512 - (n % 512)) % 512);
// A tar of [{ name, data, type }], ended by two zero blocks.
const tarOf = (entries) => Buffer.concat([...entries.flatMap(({ name, data = Buffer.alloc(0), type }) => [header(name, data.length, type), data, pad(data.length)]), Buffer.alloc(1024)]);
const tree = (folder) => Object.fromEntries(fs.readdirSync(folder, { recursive: true }).sort().filter((f) => fs.statSync(path.join(folder, f)).isFile()).map((f) => [f, fs.readFileSync(path.join(folder, f), 'latin1')]));

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const notes = {
  'trip.md': '# Trip\n\nSee [packing](./packing.md#list).\n\n![Beach](./img/beach.png)\n',
  'packing.md': '# Packing\n\n## List\n\n- Hat\n\nBack to [the trip](./trip.md).\n',
};

test('a .tar.gz of two linked notes and an image imports to the same docs as the unpacked folder, the image copied', () => {
  const folder = path.join(tmp, 'notes');
  fs.mkdirSync(path.join(folder, 'img'), { recursive: true });
  for (const [name, text] of Object.entries(notes)) fs.writeFileSync(path.join(folder, name), text);
  fs.writeFileSync(path.join(folder, 'img', 'beach.png'), png);
  const archive = path.join(tmp, 'notes.tar.gz');
  fs.writeFileSync(archive, zlib.gzipSync(tarOf([
    { name: './trip.md', data: Buffer.from(notes['trip.md']) },
    { name: 'img/', type: '5' },
    { name: 'img/beach.png', data: png },
    { name: 'packing.md', data: Buffer.from(notes['packing.md']) },
  ])));
  const [fromFolder, fromTar] = [path.join(tmp, 'folder-out'), path.join(tmp, 'tar-out')];
  assert.equal(run(['import', folder, '-o', fromFolder]).status, 0);
  const got = run(['import', archive, '-o', fromTar, '--json']);
  assert.equal(got.status, 0, got.stderr);
  const report = JSON.parse(got.stdout);
  assert.deepEqual(report.notices, []);
  assert.deepEqual(report.files.map((f) => f.ok), [true, true]);
  const docs = tree(fromTar);
  assert.deepEqual(Object.keys(docs), [path.join('img', 'beach.png'), 'packing.json', 'trip.json']);
  assert.equal(docs[path.join('img', 'beach.png')], png.toString('latin1'));
  const { [path.join('img', 'beach.png')]: _, ...jsonDocs } = docs;
  assert.deepEqual(jsonDocs, tree(fromFolder));
  assert.match(docs['trip.json'], /\.\/packing\.json#list/);
  assert.match(docs['packing.json'], /\.\/trip\.json/);
});

test('../evil and a symlink entry are refused with notices, and nothing lands outside the output folder', () => {
  const box = path.join(tmp, 'box');
  fs.mkdirSync(box);
  const archive = path.join(box, 'evil.tar');
  fs.writeFileSync(archive, tarOf([
    { name: '../evil.md', data: Buffer.from('# Evil\n') },
    { name: 'link.md', type: '2' },
    { name: 'a.md', data: Buffer.from('# A\n\n![x](../../secret.png)\n') },
  ]));
  const got = run(['import', archive, '-o', path.join(box, 'out'), '--json']);
  assert.equal(got.status, 0, got.stderr);
  assert.deepEqual(JSON.parse(got.stdout).notices.map((n) => [n.code, n.path]), [['tar_entry_unsafe', '../evil.md'], ['tar_entry_skipped', 'link.md']]);
  assert.deepEqual(fs.readdirSync(box).sort(), ['evil.tar', 'out']);
  assert.deepEqual(Object.keys(tree(path.join(box, 'out'))), ['a.json']);
  const said = run(['import', archive, '-o', path.join(box, 'out')]);
  assert.match(said.stderr, /evil\.tar: tar_entry_unsafe at \.\.\/evil\.md/);
});

test('a gzip bomb is refused before it unpacks past the cap, and nothing is written', () => {
  // 40 gzip members of 8 MB of zeros each: a few hundred kB that unpack to 320 MB.
  const member = zlib.gzipSync(Buffer.alloc(8 * 1024 * 1024));
  const archive = path.join(tmp, 'bomb.tgz');
  fs.writeFileSync(archive, Buffer.concat(Array.from({ length: 40 }, () => member)));
  const got = run(['import', archive, '-o', path.join(tmp, 'bomb-out')]);
  assert.equal(got.status, 2);
  assert.match(got.stderr, /bomb\.tgz: the archive unpacks past 256 MB/);
  assert.equal(fs.existsSync(path.join(tmp, 'bomb-out')), false);
});

test('a .tar.gz of 100,000 empty entries is cut by the work meter under 1 s', () => {
  const one = header('e.txt', 0);
  const bytes = Buffer.concat([header('a.md', 4), Buffer.from('# A\n'), pad(4), ...Array.from({ length: 100_000 }, () => one), Buffer.alloc(1024)]);
  const archive = path.join(tmp, 'many.tar.gz');
  fs.writeFileSync(archive, zlib.gzipSync(bytes));
  const { entries, notices } = underBudget(1000, () => readTarArchive(archive));
  assert.ok(entries.length > 1 && entries.length < 100_001, `${entries.length} entries`);
  assert.equal(notices.at(-1).code, 'import_work_spent');
  const got = run(['import', archive, '-o', path.join(tmp, 'many-out')]);
  assert.equal(got.status, 0, got.stderr);
  assert.match(got.stderr, /import_work_spent/);
  assert.deepEqual(Object.keys(tree(path.join(tmp, 'many-out'))), ['a.json']);
});
