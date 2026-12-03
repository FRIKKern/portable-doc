import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { untar } from './tar.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-jex-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// One ustar header: `size` bytes follow it, `type` its type flag ('0' a file, '2' a symlink, '5' a folder, 'L' a GNU long name).
function header(name, size, type = '0') {
  const h = Buffer.alloc(512);
  h.write(name.slice(0, 100), 0, 'utf8');
  h.write('0000644\0', 100);
  h.write('0000000\0', 108);
  h.write('0000000\0', 116);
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
const tree = (folder) => Object.fromEntries(fs.readdirSync(folder, { recursive: true }).sort().filter((f) => fs.statSync(path.join(folder, f)).isFile()).map((f) => [f, fs.readFileSync(path.join(folder, f), 'utf8')]));

// The RAW sample joplin-import.test.mjs reads: a notebook, two notes (one linking the other and a PNG), a tag and its link.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const id = (n) => String(n).repeat(32);
const [BOOK, TRIP, PACK, TAG, LINKED, PIC] = [1, 2, 3, 4, 5, 6].map(id);
const stamps = 'created_time: 2024-01-15T09:30:00.000Z\nupdated_time: 2024-01-16T09:30:00.123Z';
const items = {
  [BOOK]: `Holiday Plans\n\nid: ${BOOK}\nparent_id: \n${stamps}\ntype_: 2`,
  [TRIP]: `Trip ideas\n\nTake the ferry.\n\n![Beach](:/${PIC})\n\nSee [packing](:/${PACK}).\n\nid: ${TRIP}\nparent_id: ${BOOK}\n${stamps}\nis_todo: 0\nsource_url: \nmarkup_language: 1\ntype_: 1`,
  [PACK]: `Packing list\n\n- Hat\n- Towel\n\nid: ${PACK}\nparent_id: ${BOOK}\n${stamps}\ntype_: 1`,
  [TAG]: `Travel\n\nid: ${TAG}\n${stamps}\ntype_: 5`,
  [LINKED]: `id: ${LINKED}\nnote_id: ${TRIP}\ntag_id: ${TAG}\n${stamps}\ntype_: 6`,
  [PIC]: `beach.png\n\nid: ${PIC}\nmime: image/png\nfilename: \nfile_extension: png\n${stamps}\ntype_: 4`,
};
const raw = path.join(tmp, 'raw');
fs.mkdirSync(path.join(raw, 'resources'), { recursive: true });
for (const [key, text] of Object.entries(items)) fs.writeFileSync(path.join(raw, `${key}.md`), text);
fs.writeFileSync(path.join(raw, 'resources', `${PIC}.png`), png);

test('a .jex of the RAW sample imports to the same docs as the unpacked folder', () => {
  // One item named ./<id>.md, a folder entry, and the PNG named by a GNU long name, as tar writers do.
  const jex = path.join(tmp, 'notes.jex');
  fs.writeFileSync(jex, tarOf([
    ...Object.entries(items).map(([key, text], n) => ({ name: `${n ? '' : './'}${key}.md`, data: Buffer.from(text) })),
    { name: 'resources/', type: '5' },
    { name: '././@LongLink', type: 'L', data: Buffer.from(`resources/${PIC}.png\0`) },
    { name: 'resources/cut-short', data: png },
  ]));
  const [fromFolder, fromJex] = [path.join(tmp, 'folder-out'), path.join(tmp, 'jex-out')];
  assert.equal(run(['import', raw, '-o', fromFolder]).status, 0);
  const got = run(['import', jex, '-o', fromJex, '--json']);
  assert.equal(got.status, 0, got.stderr);
  const report = JSON.parse(got.stdout);
  assert.deepEqual(report.notices, []);
  assert.equal(report.files.length, 2);
  const docs = tree(fromJex);
  assert.deepEqual(Object.keys(docs), [path.join('holiday-plans', 'packing-list.json'), path.join('holiday-plans', 'trip-ideas-files', 'beach.png'), path.join('holiday-plans', 'trip-ideas.json')]);
  assert.deepEqual(docs, tree(fromFolder));
  assert.deepEqual(JSON.parse(docs[path.join('holiday-plans', 'trip-ideas.json')]).meta, { tags: ['Travel'], date: '2024-01-15T09:30:00Z', updated: '2024-01-16T09:30:00.123Z' });
});

test('an entry named ../evil or from the root is refused with a notice, and nothing lands outside the output folder', () => {
  const evil = `Evil\n\nid: ${id(9)}\nparent_id: \ntype_: 1`;
  const bytes = tarOf([{ name: '../evil.md', data: Buffer.from(evil) }, { name: '/abs.md', data: Buffer.from(evil) }, { name: `${PACK}.md`, data: Buffer.from(items[PACK]) }]);
  const { entries, notices } = untar(bytes);
  assert.deepEqual(entries.map((e) => e.name), [`${PACK}.md`]);
  assert.deepEqual(notices.map((n) => [n.code, n.path]), [['tar_entry_unsafe', '../evil.md'], ['tar_entry_unsafe', '/abs.md']]);

  const box = path.join(tmp, 'box');
  fs.mkdirSync(box);
  fs.writeFileSync(path.join(box, 'evil.jex'), bytes);
  const got = run(['import', path.join(box, 'evil.jex'), '-o', path.join(box, 'out'), '--json']);
  assert.equal(got.status, 0, got.stderr);
  assert.deepEqual(JSON.parse(got.stdout).notices.map((n) => n.code), ['tar_entry_unsafe', 'tar_entry_unsafe']);
  assert.deepEqual(fs.readdirSync(box).sort(), ['evil.jex', 'out']);
  assert.deepEqual(Object.keys(tree(path.join(box, 'out'))), ['packing-list.json']);
});

test('a symlink entry is skipped with a notice; regular files around it are read', () => {
  const { entries, notices } = untar(tarOf([{ name: 'a.md', data: Buffer.from('A') }, { name: 'link.md', type: '2' }, { name: 'b.md', data: Buffer.from('B') }]));
  assert.deepEqual(entries.map((e) => [e.name, e.data.toString()]), [['a.md', 'A'], ['b.md', 'B']]);
  assert.deepEqual(notices.map((n) => [n.code, n.path]), [['tar_entry_skipped', 'link.md']]);
});

test('a tar of 100,000 empty entries is cut by the work meter under 1 s', () => {
  const one = header('e.md', 0);
  const bytes = Buffer.concat(Array.from({ length: 100_000 }, () => one));
  const { entries, notices } = underBudget(1000, () => untar(bytes));
  assert.ok(entries.length > 0 && entries.length < 100_000, `${entries.length} entries`);
  assert.equal(notices.at(-1).code, 'import_work_spent');
});

test('a huge declared size, a size past the end and bytes that are no tar throw, and import names them', () => {
  assert.throws(() => untar(Buffer.concat([header('big.md', 0o77777777777), Buffer.alloc(1024)])), /big\.md: it is past 64 MB/);
  assert.throws(() => untar(Buffer.concat([header('short.md', 4096), Buffer.alloc(512)])), /short\.md: its data runs past the end/);
  assert.throws(() => untar(Buffer.alloc(512, 'x')), /not a tar file/);
  const bad = path.join(tmp, 'bad.jex');
  fs.writeFileSync(bad, header('big.md', 0o77777777777));
  const got = run(['import', bad, '-o', path.join(tmp, 'bad-out')]);
  assert.equal(got.status, 2);
  assert.match(got.stderr, /big\.md: it is past 64 MB/);
});
