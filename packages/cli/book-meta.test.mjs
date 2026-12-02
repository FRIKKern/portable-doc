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

// The entries of a zip by name, read by their local headers: { name: text }.
function unzip(bytes) {
  const out = {};
  let at = 0;
  while (bytes.readUInt32LE(at) === 0x04034b50) {
    const method = bytes.readUInt16LE(at + 8);
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const body = bytes.subarray(start, start + size);
    out[bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8')] = (method === 8 ? zlib.inflateRawSync(body) : body).toString('latin1');
    at = start + size;
  }
  return out;
}

const u32 = (n) => Buffer.from([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
// A 1x1 PNG header, as far as the size reader looks: signature, then the IHDR chunk.
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), u32(13), Buffer.from('IHDR'), u32(1), u32(1), Buffer.from([8, 6, 0, 0, 0]), u32(0)]);
const doc = (meta) => JSON.stringify({ title: 'Harbour guide', meta, blocks: [{ type: 'heading', level: 1, text: 'Tides' }] });

test('book of a folder takes its creator, language, date and cover from the first doc meta', () => {
  const dir = path.join(tmp, 'meta');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'front.png'), png);
  fs.writeFileSync(path.join(dir, 'a.json'), doc({ author: 'Ada Berg', lang: 'nb', date: '2026-12-02', cover: './front.png' }));
  const out = path.join(tmp, 'meta.epub');
  const r = run(['book', dir, '-o', out, '--verify']);
  assert.equal(r.status, 0, r.stderr);
  const book = unzip(fs.readFileSync(out));
  const opf = book['EPUB/package.opf'];
  assert.match(opf, /<dc:creator id="creator-1">Ada Berg<\/dc:creator>/);
  assert.match(opf, /<dc:language>nb<\/dc:language>/);
  assert.match(opf, /<dc:date>2026-12-02<\/dc:date>/);
  assert.match(opf, /properties="cover-image"/);
  assert.match(book['EPUB/nav.xhtml'], /xml:lang="nb"/);
});

test('--cover a 1x1 png adds a cover-image item and a cover page first in the spine; --author twice gives two creators', () => {
  const file = path.join(tmp, 'plain.json');
  fs.writeFileSync(file, doc({}));
  const cover = path.join(tmp, 'cover.png');
  fs.writeFileSync(cover, png);
  const out = path.join(tmp, 'cover.epub');
  const r = run(['book', file, '-o', out, '--cover', cover, '--author', 'Ada Berg', '--author=Ola Nord', '--lang', 'nn', '--verify']);
  assert.equal(r.status, 0, r.stderr);
  const book = unzip(fs.readFileSync(out));
  const opf = book['EPUB/package.opf'];
  assert.match(opf, /<item id="cover-image" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(opf, /<item id="cover" href="cover\.xhtml" media-type="application\/xhtml\+xml"\/>/);
  assert.match(opf, /<spine>\n<itemref idref="cover"\/>\n<itemref idref="chapter-1"\/>/);
  assert.deepEqual([...opf.matchAll(/<dc:creator[^>]*>([^<]*)<\/dc:creator>/g)].map((m) => m[1]), ['Ada Berg', 'Ola Nord']);
  assert.match(opf, /<dc:language>nn<\/dc:language>/);
  assert.match(book['EPUB/cover.xhtml'], /<img src="images\/cover\.png" alt="Harbour guide" width="1" height="1"\/>/);
  assert.equal(book['EPUB/images/cover.png'], png.toString('latin1'));
});

test('no author is fine; a cover that is a text file, a bad --lang or --date is a usage error and writes no book', () => {
  const file = path.join(tmp, 'bare.json');
  fs.writeFileSync(file, doc({}));
  const out = path.join(tmp, 'bare.epub');
  const r = run(['book', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(unzip(fs.readFileSync(out))['EPUB/package.opf'], /dc:creator|cover/);
  const notes = path.join(tmp, 'notes.txt');
  fs.writeFileSync(notes, 'not an image');
  const refused = path.join(tmp, 'refused.epub');
  for (const args of [['--cover', notes], ['--cover', path.join(tmp, 'missing.png')], ['--lang', 'not a tag'], ['--date', 'soon'], ['--author', '']]) {
    const bad = run(['book', file, '-o', refused, ...args]);
    assert.equal(bad.status, 2, `${args.join(' ')}: ${bad.stderr}`);
    assert.ok(!fs.existsSync(refused), `${args.join(' ')}: no book written`);
  }
  assert.match(run(['book', file, '-o', refused, '--cover', notes]).stderr, /is not a png or jpeg image/);
});
