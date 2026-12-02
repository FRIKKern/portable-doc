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

// The zip's entries by name, read by their local headers: { name: Buffer }, and the names in order.
function unzip(bytes) {
  const out = new Map();
  let at = 0;
  while (bytes.readUInt32LE(at) === 0x04034b50) {
    const method = bytes.readUInt16LE(at + 8);
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const body = bytes.subarray(start, start + size);
    out.set(bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8'), method === 8 ? zlib.inflateRawSync(body) : body);
    at = start + size;
  }
  return out;
}
const read = (file) => {
  const entries = unzip(fs.readFileSync(file));
  return (name) => entries.get(name)?.toString('utf8');
};

// A real 1x1 png.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const doc = (title, meta) => JSON.stringify({ title, ...(meta ? { meta } : {}), blocks: [{ type: 'heading', level: 1, text: title }, { type: 'paragraph', text: 'Words.' }] });
const write = (rel, data) => {
  const file = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  return file;
};

test('book of a folder takes author, language, date and cover from the first doc\'s meta, no flags needed', () => {
  write('shelf/cover.png', png);
  write('shelf/01-tides.json', doc('Tides', { author: 'Ola Nordmann', lang: 'nb', date: '2026-11-03', cover: './cover.png' }));
  write('shelf/02-moorings.json', doc('Moorings', { author: 'Someone Else', lang: 'en' }));
  const out = path.join(tmp, 'shelf.epub');
  const r = run(['book', path.join(tmp, 'shelf'), '-o', out, '--verify']);
  assert.equal(r.status, 0, r.stderr);
  const get = read(out);
  const opf = get('EPUB/package.opf');
  assert.match(opf, /<dc:creator id="creator-1">Ola Nordmann<\/dc:creator>/);
  assert.doesNotMatch(opf, /Someone Else/, 'only the first doc names the book');
  assert.match(opf, /<dc:language>nb<\/dc:language>/);
  assert.match(opf, /xml:lang="nb"/);
  assert.match(opf, /<dc:date>2026-11-03<\/dc:date>/);
  assert.match(opf, /<item id="cover-image" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.ok(get('EPUB/images/cover.png'), 'the cover image is packed');
});

test('--cover a 1x1 png adds a cover-image item and a cover page first in the spine', () => {
  const cover = write('cover/front.png', png);
  const file = write('cover/guide.json', doc('Guide'));
  const out = path.join(tmp, 'cover.epub');
  const r = run(['book', file, '-o', out, '--cover', cover, '--verify']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /1 chapter, 0 images packed, a cover/);
  const get = read(out);
  const opf = get('EPUB/package.opf');
  assert.match(opf, /<item id="cover-image" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(opf, /<item id="cover" href="cover\.xhtml" media-type="application\/xhtml\+xml"\/>/);
  assert.match(opf, /<meta name="cover" content="cover-image"\/>/);
  assert.match(opf, /<spine>\n<itemref idref="cover"\/>\n<itemref idref="chapter-1"\/>/, 'the cover page reads first');
  assert.match(opf, /<dc:language>en<\/dc:language>/, 'no meta.lang and no --lang: en');
  assert.doesNotMatch(opf, /<dc:creator/, 'no author is fine');
  assert.match(get('EPUB/cover.xhtml'), /<img role="doc-cover" src="images\/cover\.png" alt="Guide" width="1" height="1"\/>/);
  assert.match(get('EPUB/nav.xhtml'), /<a epub:type="cover" href="cover\.xhtml">Cover<\/a>/);
  assert.deepEqual(unzip(fs.readFileSync(out)).get('EPUB/images/cover.png'), png, 'the cover packed as it is');
});

test('--author twice gives two creators, over the doc\'s own; --lang and --date over meta', () => {
  const file = write('authors/guide.json', doc('Guide', { authors: [{ name: 'Meta Writer' }], lang: 'nb', date: '2026-01-01' }));
  const out = path.join(tmp, 'authors.epub');
  const r = run(['book', file, '-o', out, '--author', 'Kari Nordmann', '--author=Ola Nordmann', '--lang', 'pt-BR', '--date', '2026-12-01', '--verify']);
  assert.equal(r.status, 0, r.stderr);
  const opf = read(out)('EPUB/package.opf');
  assert.match(opf, /<dc:creator id="creator-1">Kari Nordmann<\/dc:creator>\n<dc:creator id="creator-2">Ola Nordmann<\/dc:creator>/);
  assert.doesNotMatch(opf, /Meta Writer/);
  assert.match(opf, /<dc:language>pt-BR<\/dc:language>/);
  assert.match(opf, /<dc:date>2026-12-01<\/dc:date>/);
  assert.doesNotMatch(opf, /cover/, 'no cover given, none written');
});

test('a cover that is a text file, a bad --lang or --date, or an --author with no name is a usage error', () => {
  const file = write('bad/guide.json', doc('Guide'));
  const text = write('bad/cover.png', 'not a picture\n');
  const out = path.join(tmp, 'bad.epub');
  const cover = run(['book', file, '-o', out, '--cover', text]);
  assert.equal(cover.status, 2);
  assert.match(cover.stderr, /--cover .*cover\.png is not a png or jpeg/);
  assert.equal(fs.existsSync(out), false, 'no book written');
  assert.equal(run(['book', file, '-o', out, '--cover', path.join(tmp, 'bad', 'none.png')]).status, 2);
  assert.match(run(['book', file, '-o', out, '--lang', 'not a tag']).stderr, /--lang takes a language tag/);
  assert.match(run(['book', file, '-o', out, '--date', 'yesterday']).stderr, /--date takes a date/);
  assert.match(run(['book', file, '-o', out, '--author']).stderr, /--author needs a name/);
  assert.match(run(['book', '--check', out, '--author', 'X']).stderr, /--check reads a book; it takes no/);
  assert.equal(fs.existsSync(out), false);
});

test('a meta.cover that is not a picture is named on stderr and the book is made without one', () => {
  write('meta-bad/cover.png', 'text\n');
  const file = write('meta-bad/guide.json', doc('Guide', { cover: './cover.png' }));
  const out = path.join(tmp, 'meta-bad.epub');
  const r = run(['book', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /cover \.\/cover\.png is not a png or jpeg; the book has no cover/);
  assert.doesNotMatch(read(out)('EPUB/package.opf'), /cover-image/);
});
