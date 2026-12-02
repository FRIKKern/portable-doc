// portable-doc book's package metadata: writers, language, date and cover from the flags, else the first doc's meta.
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

// A 1x1 PNG, whole and readable.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

// The zip's entries by name, read by their local headers: { name: Buffer }.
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

const write = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value));
  return file;
};
const chapter = (meta, text = 'Hei') => ({ title: text, meta, blocks: [{ type: 'heading', level: 1, text }] });
const book = (args) => {
  const out = path.join(tmp, `book-${Math.random().toString(36).slice(2)}.epub`);
  const r = run(['book', ...args, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const entries = unzip(fs.readFileSync(out));
  return { r, entries, opf: entries['EPUB/package.opf'].toString('utf8') };
};

test('a folder whose first doc has meta.author and meta.lang nb gives dc:creator and dc:language nb, with no flags', () => {
  const dir = path.join(tmp, 'front-matter');
  write(path.join(dir, 'a.json'), chapter({ author: 'Ada Lovelace', lang: 'nb', date: '2026-12-02' }));
  write(path.join(dir, 'b.json'), chapter({}, 'Mer'));
  const { opf, entries } = book([dir]);
  assert.match(opf, /<dc:creator id="creator-1">Ada Lovelace<\/dc:creator>/);
  assert.match(opf, /<dc:language>nb<\/dc:language>/);
  assert.match(opf, /<dc:date>2026-12-02<\/dc:date>/);
  assert.match(opf, /unique-identifier="book-id"/);
  assert.match(opf, /<meta property="dcterms:modified">/);
  assert.doesNotMatch(opf, /cover/, 'no cover given, none written');
  assert.match(entries['EPUB/chapter-2.xhtml'].toString('utf8'), /xml:lang="nb"/, 'a chapter with no meta.lang takes the book\'s');
});

test('--cover a 1x1 png adds the cover-image item and a cover page first in the spine', () => {
  const doc = write(path.join(tmp, 'cover', 'guide.json'), chapter({}));
  const cover = write(path.join(tmp, 'cover', 'cover.png'), png);
  const { opf, entries, r } = book([doc, '--cover', cover]);
  assert.match(opf, /<item id="cover-image" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(opf, /<item id="cover" href="cover\.xhtml" media-type="application\/xhtml\+xml" properties="svg"\/>/);
  assert.match(opf, /<spine>\n<itemref idref="cover"\/>\n<itemref idref="chapter-1"\/>/);
  assert.deepEqual(entries['EPUB/images/cover.png'], png);
  const page = entries['EPUB/cover.xhtml'].toString('utf8');
  assert.match(page, /epub:type="cover"/);
  assert.match(page, /viewBox="0 0 1 1"/);
  assert.match(page, /xlink:href="images\/cover\.png"/);
  assert.match(r.stderr, /1 chapter, 0 images packed, a cover/);
});

test('--author twice gives two creators, and the flags win over the doc\'s meta', () => {
  const doc = write(path.join(tmp, 'two', 'guide.json'), chapter({ author: 'Meta Name', lang: 'nb', date: '2020' }));
  const { opf } = book([doc, '--author', 'Ada', '--author=Bo & Co', '--lang', 'en-GB', '--date', '2026-01-31']);
  assert.deepEqual([...opf.matchAll(/<dc:creator id="creator-\d">([^<]*)<\/dc:creator>/g)].map((m) => m[1]), ['Ada', 'Bo &#38; Co']);
  assert.match(opf, /<dc:language>en-GB<\/dc:language>/);
  assert.match(opf, /<dc:date>2026-01-31<\/dc:date>/);
});

test('meta.authors and meta.cover from the doc\'s folder fill the book; no writer is fine', () => {
  const doc = write(path.join(tmp, 'meta-cover', 'guide.json'), chapter({ authors: ['Ada', 'Bo'], cover: './img/front.png' }));
  write(path.join(tmp, 'meta-cover', 'img', 'front.png'), png);
  const { opf } = book([doc]);
  assert.equal([...opf.matchAll(/<dc:creator /g)].length, 2);
  assert.match(opf, /properties="cover-image"/);
  const plain = book([write(path.join(tmp, 'plain', 'guide.json'), chapter({}))]).opf;
  assert.doesNotMatch(plain, /dc:creator/);
  assert.match(plain, /<dc:language>en<\/dc:language>/);
});

test('a cover that is a text file is a usage error, and so is a bad --lang or --date', () => {
  const doc = write(path.join(tmp, 'bad', 'guide.json'), chapter({}));
  const text = write(path.join(tmp, 'bad', 'cover.png'), 'not a picture\n');
  const out = path.join(tmp, 'bad.epub');
  const r = run(['book', doc, '-o', out, '--cover', text]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--cover .* is not a readable png or jpeg/);
  assert.ok(!fs.existsSync(out), 'no book written');
  assert.equal(run(['book', doc, '-o', out, '--lang', 'not a tag']).status, 2);
  assert.equal(run(['book', doc, '-o', out, '--date', 'yesterday']).status, 2);
  assert.equal(run(['book', doc, '-o', out, '--author']).status, 2);
  const metaBad = write(path.join(tmp, 'bad', 'meta.json'), chapter({ cover: './cover.png' }));
  const m = run(['book', metaBad, '-o', out]);
  assert.equal(m.status, 2);
  assert.match(m.stderr, /meta\.cover \.\/cover\.png is not a readable png or jpeg/);
});
