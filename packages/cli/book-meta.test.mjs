import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-book-meta-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The entries of a zip, in order, by their local headers: [{ name, text }].
function unzip(bytes) {
  const out = [];
  let at = 0;
  while (bytes.readUInt32LE(at) === 0x04034b50) {
    const method = bytes.readUInt16LE(at + 8);
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const body = bytes.subarray(start, start + size);
    out.push({ name: bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8'), data: method === 8 ? zlib.inflateRawSync(body) : body });
    at = start + size;
  }
  return out;
}

const opfOf = (file) => unzip(fs.readFileSync(file)).find((e) => e.name === 'EPUB/package.opf').data.toString('utf8');
const spineOf = (opf) => [...opf.slice(opf.indexOf('<spine')).matchAll(/<itemref idref="([^"]+)"\/>/g)].map((m) => m[1]);

// A real 1x1 png.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const doc = (meta) => JSON.stringify({ title: 'Harbour guide', meta, blocks: [{ type: 'heading', level: 1, text: 'Tides' }, { type: 'paragraph', text: 'The tide turns at noon.' }] });

test('book of a folder takes the creator, language, date and cover from the first doc meta', () => {
  const dir = path.join(tmp, 'meta');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'cover.png'), png);
  fs.writeFileSync(path.join(dir, 'a.json'), doc({ lang: 'nb', author: 'Kari Nordmann', date: '2026-05-17', cover: './cover.png' }));
  fs.writeFileSync(path.join(dir, 'b.json'), doc({}));
  const out = path.join(tmp, 'meta.epub');
  const r = run(['book', dir, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const opf = opfOf(out);
  assert.match(opf, /<dc:creator id="creator-1">Kari Nordmann<\/dc:creator>/);
  assert.match(opf, /<dc:language>nb<\/dc:language>/);
  assert.match(opf, /<dc:date>2026-05-17<\/dc:date>/);
  assert.match(opf, /properties="cover-image"/);
  assert.match(opf, /unique-identifier="book-id"/);
  assert.match(opf, /<meta property="dcterms:modified">/);
  assert.deepEqual(spineOf(opf), ['cover', 'chapter-1', 'chapter-2']);
  const entries = unzip(fs.readFileSync(out));
  assert.match(entries.find((e) => e.name === 'EPUB/chapter-2.xhtml').data.toString('utf8'), /xml:lang="nb"/, 'a chapter with no lang of its own takes the book language');
});

test('--cover a 1x1 png adds a cover-image item and a cover page first in the spine; --author twice gives two creators', () => {
  const file = path.join(tmp, 'one.json');
  fs.writeFileSync(file, doc({}));
  const cover = path.join(tmp, 'cover.png');
  fs.writeFileSync(cover, png);
  const out = path.join(tmp, 'one.epub');
  const r = run(['book', file, '-o', out, '--cover', cover, '--author', 'Kari Nordmann', '--author=Ola Nordmann', '--lang', 'nn', '--date', '2026']);
  assert.equal(r.status, 0, r.stderr);
  const opf = opfOf(out);
  assert.match(opf, /<item id="cover-image" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(opf, /<item id="cover" href="cover\.xhtml" media-type="application\/xhtml\+xml" properties="svg"\/>/);
  assert.deepEqual(spineOf(opf), ['cover', 'chapter-1']);
  assert.deepEqual([...opf.matchAll(/<dc:creator[^>]*>([^<]*)<\/dc:creator>/g)].map((m) => m[1]), ['Kari Nordmann', 'Ola Nordmann']);
  assert.match(opf, /<dc:language>nn<\/dc:language>/);
  assert.match(opf, /<dc:date>2026<\/dc:date>/);
  const entries = unzip(fs.readFileSync(out));
  assert.deepEqual(entries.find((e) => e.name === 'EPUB/images/cover.png').data, png);
  assert.match(entries.find((e) => e.name === 'EPUB/cover.xhtml').data.toString('utf8'), /viewBox="0 0 1 1"/);
});

test('no author is fine: no creator, no cover page', () => {
  const file = path.join(tmp, 'plain.json');
  fs.writeFileSync(file, doc({}));
  const out = path.join(tmp, 'plain.epub');
  const r = run(['book', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const opf = opfOf(out);
  assert.doesNotMatch(opf, /dc:creator|cover-image/);
  assert.deepEqual(spineOf(opf), ['chapter-1']);
});

test('a cover that is a text file, a cover not there, a bad --lang or --date are usage errors', () => {
  const file = path.join(tmp, 'bad.json');
  fs.writeFileSync(file, doc({}));
  const notImage = path.join(tmp, 'cover.txt');
  fs.writeFileSync(notImage, 'not an image\n');
  const out = path.join(tmp, 'bad.epub');
  const r = run(['book', file, '-o', out, '--cover', notImage]);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /not a png or jpeg/);
  assert.ok(!fs.existsSync(out), 'no book written');
  assert.equal(run(['book', file, '-o', out, '--cover', path.join(tmp, 'missing.png')]).status, 2);
  assert.equal(run(['book', file, '-o', out, '--lang', 'not a tag']).status, 2);
  assert.equal(run(['book', file, '-o', out, '--date', 'May']).status, 2);
  assert.equal(run(['book', file, '-o', out, '--author']).status, 2);
});
