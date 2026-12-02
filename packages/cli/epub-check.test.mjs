import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { crc32, ENTRY_CAP_MB, unzip, zip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-epub-check-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const book = path.join(tmp, 'good.epub');
let entries;

before(() => {
  const dir = path.join(tmp, 'docs');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'map.png'), png);
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ title: 'Harbour', blocks: [{ type: 'heading', level: 1, text: 'Tides' }, { type: 'image', src: './map.png', alt: 'Map' }] }));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify({ title: 'Boats', blocks: [{ type: 'heading', level: 2, text: 'Later' }, { type: 'paragraph', text: 'Rope & sail' }] }));
  const r = run(['book', dir, '-o', book, '--verify']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /good\.epub: sound \(a structural check, not epubcheck\)/);
  entries = unzip(fs.readFileSync(book));
});

// The book with `change(name, text)` applied to each entry's text (null drops it), written and checked: [status, stderr].
function broken(file, change, pack = zip) {
  const out = [];
  for (const e of entries) {
    const data = e.name.startsWith('EPUB/images/') ? e.data : change(e.name, e.data.toString('utf8'));
    if (data !== null) out.push({ name: e.name, data, store: e.name === 'mimetype' });
  }
  fs.writeFileSync(path.join(tmp, file), pack(out));
  const r = run(['book', '--check', path.join(tmp, file)]);
  return [r.status, r.stderr];
}
const same = (_, text) => text;

// A zip whose first entry is deflated, its local and central headers patched to say so.
function deflateFirst([first, ...rest]) {
  const data = Buffer.from(first.data);
  const bytes = zip([{ name: first.name, data: zlib.deflateRawSync(data), store: true }, ...rest]);
  const dir = bytes.readUInt32LE(bytes.length - 6);
  for (const [at, method, crc, size] of [[0, 8, 14, 22], [dir, 10, 16, 24]]) {
    bytes.writeUInt16LE(8, at + method);
    bytes.writeUInt32LE(crc32(data), at + crc);
    bytes.writeUInt32LE(data.length, at + size);
  }
  return bytes;
}

test('book --check passes a book that book writes from a two-doc folder, and its rebuilt copy', () => {
  const r = run(['book', '--check', book]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /sound/);
  assert.deepEqual(broken('copy.epub', same), [0, `${path.join(tmp, 'copy.epub')}: sound (a structural check, not epubcheck)\n`]);
});

test('book --check fails a compressed or wrong mimetype, naming it', () => {
  const [status, stderr] = broken('deflated.epub', same, deflateFirst);
  assert.equal(status, 1, stderr);
  assert.match(stderr, /deflated\.epub: mimetype: is compressed; it must be stored\n/);
  const [status2, stderr2] = broken('wrong.epub', (name, text) => (name === 'mimetype' ? 'application/zip' : text));
  assert.equal(status2, 1);
  assert.match(stderr2, /mimetype: reads "application\/zip", not "application\/epub\+zip"/);
});

test('book --check fails a missing image, naming the file inside the book', () => {
  const out = path.join(tmp, 'no-image.epub');
  fs.writeFileSync(out, zip(entries.filter((e) => !e.name.startsWith('EPUB/images/')).map((e) => ({ ...e, store: e.name === 'mimetype' }))));
  const r = run(['book', '--check', out]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no-image\.epub: EPUB\/images\/image-1\.png: in the manifest \(image-1\) but not in the book\n/);
});

test('book --check fails a duplicate manifest id', () => {
  const [status, stderr] = broken('dup.epub', (name, text) => (name === 'EPUB/package.opf' ? text.replace('id="image-1"', 'id="chapter-2"') : text));
  assert.equal(status, 1);
  assert.match(stderr, /EPUB\/package\.opf: id "chapter-2" is used more than once\n/);
});

test('book --check fails a nav link to a fragment the page does not have', () => {
  const [status, stderr] = broken('nav.epub', (name, text) => (name === 'EPUB/nav.xhtml' ? text.replace('chapter-1.xhtml#tides', 'chapter-1.xhtml#gone') : text));
  assert.equal(status, 1);
  assert.match(stderr, /EPUB\/nav\.xhtml: link chapter-1\.xhtml#gone: EPUB\/chapter-1\.xhtml has no id "gone"\n/);
});

test('book --check fails an XHTML page that is not XML, with the line', () => {
  const [status, stderr] = broken('bad-page.epub', (name, text) => (name === 'EPUB/chapter-2.xhtml' ? text.replace('</body>', '<p>open</body>') : text));
  assert.equal(status, 1);
  assert.match(stderr, /EPUB\/chapter-2\.xhtml: not well-formed XML: line \d+: <\/body> closes <p>\n/);
  assert.match(stderr, /1 problem found\n$/);
});

test('book --check takes one file and no writing flags; an unreadable file exits 2', () => {
  assert.equal(run(['book', '--check']).status, 2);
  assert.equal(run(['book', '--check', book, '-o', path.join(tmp, 'x.epub')]).status, 2);
  assert.equal(run(['book', '--check', path.join(tmp, 'none.epub')]).status, 2);
  const notZip = path.join(tmp, 'not-zip.epub');
  fs.writeFileSync(notZip, 'hello');
  const r = run(['book', '--check', notZip]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not-zip\.epub: not a zip it can read: not a zip file\n/);
});

test('book --check names an entry that inflates past its cap, without running out of memory', () => {
  const out = path.join(tmp, 'bomb.epub');
  const bomb = { name: 'EPUB/bomb.bin', data: Buffer.alloc((ENTRY_CAP_MB + 1) * 1024 * 1024) };
  fs.writeFileSync(out, zip([...entries.map((e) => ({ ...e, store: e.name === 'mimetype' })), bomb]));
  const r = run(['book', '--check', out]);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, new RegExp(`bomb\\.epub: not a zip it can read: EPUB/bomb\\.bin: inflates past ${ENTRY_CAP_MB} MB\n`));
});
