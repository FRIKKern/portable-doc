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

// The entries of a zip by their local headers, inflated: { name: Buffer }.
function unzip(bytes) {
  const out = {};
  let at = 0;
  while (bytes.readUInt32LE(at) === 0x04034b50) {
    const method = bytes.readUInt16LE(at + 8);
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const body = bytes.subarray(start, start + size);
    out[bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8')] = method === 8 ? zlib.inflateRawSync(body) : body;
    at = start + size;
  }
  return out;
}

// A 1x1 png: the signature and an IHDR chunk are all image-size reads.
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89])]);
const doc = (meta, text) => JSON.stringify({ title: text, meta, blocks: [{ type: 'heading', level: 1, text }] });

const folder = (name, meta) => {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'a.json'), doc(meta, 'First'));
  fs.writeFileSync(path.join(dir, 'b.json'), doc({}, 'Second'));
  return dir;
};

const book = (args) => {
  const out = path.join(tmp, `${path.basename(args[0])}-${Math.random().toString(36).slice(2)}.epub`);
  const r = run(['book', ...args, '-o', out, '--verify']);
  assert.equal(r.status, 0, r.stderr);
  return unzip(fs.readFileSync(out));
};

test('book of a folder takes the first doc meta: dc:creator, dc:language nb, dc:date and the cover', () => {
  const dir = folder('front', { author: 'Kari Nordmann', lang: 'nb', date: '2026-12-02', cover: './cover.png' });
  fs.writeFileSync(path.join(dir, 'cover.png'), png);
  const files = book([dir]);
  const opf = files['EPUB/package.opf'].toString('utf8');
  assert.match(opf, /<dc:creator>Kari Nordmann<\/dc:creator>/);
  assert.match(opf, /<dc:language>nb<\/dc:language>/);
  assert.match(opf, /<dc:date>2026-12-02<\/dc:date>/);
  assert.match(opf, /properties="cover-image"/);
  assert.match(files['EPUB/chapter-2.xhtml'].toString('utf8'), /xml:lang="nb"/, 'a chapter with no lang of its own takes the book language');
});

test('--cover a 1x1 png adds a cover-image item and a cover page first in the spine', () => {
  const cover = path.join(tmp, 'cover.png');
  fs.writeFileSync(cover, png);
  const files = book([folder('covered', {}), '--cover', cover]);
  const opf = files['EPUB/package.opf'].toString('utf8');
  assert.match(opf, /<item id="cover-image" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(opf, /<item id="cover" href="cover\.xhtml" media-type="application\/xhtml\+xml"\/>/);
  assert.match(opf, /<spine>\n<itemref idref="cover"\/>\n<itemref idref="chapter-1"\/>/);
  assert.match(opf, /<meta name="cover" content="cover-image"\/>/);
  assert.match(opf, /unique-identifier="book-id"/);
  assert.match(opf, /<meta property="dcterms:modified">/);
  assert.deepEqual(files['EPUB/images/cover.png'], png);
  assert.match(files['EPUB/cover.xhtml'].toString('utf8'), /<img src="images\/cover\.png" alt="covered" width="1" height="1"/);
  assert.doesNotMatch(opf, /dc:creator/, 'no author is fine');
});

test('--author twice gives two creators, over the meta; --lang over meta.lang', () => {
  const files = book([folder('authors', { author: 'Meta Writer', lang: 'nb' }), '--author', 'Ada Lind', '--author=Ola Berg', '--lang', 'en-GB']);
  const opf = files['EPUB/package.opf'].toString('utf8');
  assert.deepEqual([...opf.matchAll(/<dc:creator>([^<]*)<\/dc:creator>/g)].map((m) => m[1]), ['Ada Lind', 'Ola Berg']);
  assert.match(opf, /<dc:language>en-GB<\/dc:language>/);
});

test('meta.authors as a list gives a creator each', () => {
  const opf = book([folder('list', { authors: ['One', 'Two'] })])['EPUB/package.opf'].toString('utf8');
  assert.deepEqual([...opf.matchAll(/<dc:creator>([^<]*)<\/dc:creator>/g)].map((m) => m[1]), ['One', 'Two']);
});

test('a cover that is a text file, or not there, is a usage error and no book is written; so is a bad --lang or --date', () => {
  const dir = folder('bad', {});
  const textCover = path.join(tmp, 'cover.txt');
  fs.writeFileSync(textCover, 'not an image');
  const out = path.join(tmp, 'bad.epub');
  for (const args of [['--cover', textCover], ['--cover', path.join(tmp, 'missing.png')], ['--lang', 'not a tag'], ['--date', 'yesterday'], ['--author', '']]) {
    const r = run(['book', dir, '-o', out, ...args]);
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stderr}`);
    assert.ok(!fs.existsSync(out), `${args.join(' ')}: no book written`);
  }
  assert.match(run(['book', dir, '-o', out, '--cover', textCover]).stderr, /is not a png or jpeg image/);
  fs.writeFileSync(path.join(dir, 'a.json'), doc({ cover: './nope.txt' }, 'First'));
  fs.writeFileSync(path.join(dir, 'nope.txt'), 'text');
  assert.equal(run(['book', dir, '-o', out]).status, 2, 'a meta.cover that is not an image is a usage error too');
  assert.equal(run(['book', '--check', out, '--author', 'X']).status, 2, '--check takes no --author');
});
