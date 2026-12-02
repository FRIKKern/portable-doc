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

// A book's files by name, read by the zip's local headers: { name: text }.
function files(out) {
  const bytes = fs.readFileSync(out);
  const found = {};
  let at = 0;
  while (bytes.readUInt32LE(at) === 0x04034b50) {
    const method = bytes.readUInt16LE(at + 8);
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const body = bytes.subarray(start, start + size);
    found[bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8')] = (method === 8 ? zlib.inflateRawSync(body) : body).toString('latin1');
    at = start + size;
  }
  return found;
}

// A real 1x1 PNG.
const onePx = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const doc = (title, meta) => ({ title, ...(meta ? { meta } : {}), blocks: [{ type: 'heading', level: 1, text: title }, { type: 'paragraph', text: 'Words' }] });
const write = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value));
};
const spine = (opf) => [...opf.matchAll(/<itemref idref="([^"]+)"/g)].map((m) => m[1]);

test('a folder whose first doc has meta.author, meta.lang nb, meta.date and meta.cover needs no flags', () => {
  const dir = path.join(tmp, 'front');
  write(path.join(dir, 'a.json'), doc('Tides', { author: 'Kari Nordmann', lang: 'nb', date: '2026-05-17', cover: './art/cover.png' }));
  write(path.join(dir, 'b.json'), doc('Moorings'));
  write(path.join(dir, 'art', 'cover.png'), onePx);
  const out = path.join(tmp, 'front.epub');
  const r = run(['book', dir, '-o', out, '--verify']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /sound/);
  const book = files(out);
  const opf = book['EPUB/package.opf'];
  assert.match(opf, /<dc:creator id="creator-1">Kari Nordmann<\/dc:creator>/);
  assert.match(opf, /<dc:language>nb<\/dc:language>/);
  assert.match(opf, /<dc:date>2026-05-17<\/dc:date>/);
  assert.match(opf, /properties="cover-image"/);
  assert.match(book['EPUB/chapter-2.xhtml'], /xml:lang="nb"/, 'a chapter with no meta.lang takes the book\'s');
});

test('book --cover a 1x1 png adds a cover-image item and a cover page first in the spine', () => {
  const file = path.join(tmp, 'cover', 'guide.json');
  write(file, doc('Guide'));
  const png = path.join(tmp, 'cover', 'cover.png');
  write(png, onePx);
  const out = path.join(tmp, 'cover.epub');
  const r = run(['book', file, '-o', out, '--cover', png, '--author', 'Ada Writer', '--verify']);
  assert.equal(r.status, 0, r.stderr);
  const book = files(out);
  const opf = book['EPUB/package.opf'];
  assert.match(opf, /<item id="cover-image" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(opf, /<meta name="cover" content="cover-image"\/>/);
  assert.deepEqual(spine(opf), ['cover', 'chapter-1']);
  assert.match(book['EPUB/cover.xhtml'], /viewBox="0 0 1 1"/);
  assert.match(book['EPUB/cover.xhtml'], /xlink:href="images\/cover\.png"/);
  assert.equal(book['EPUB/images/cover.png'], onePx.toString('latin1'));
  assert.match(opf, /<dc:creator id="creator-1">Ada Writer<\/dc:creator>/);
  assert.match(opf, /<dc:language>en<\/dc:language>/);
});

test('book --author twice gives two creators, and --author and --lang win over the doc\'s meta', () => {
  const file = path.join(tmp, 'two', 'guide.json');
  write(file, doc('Guide', { authors: ['Meta Person'], lang: 'nb' }));
  const out = path.join(tmp, 'two.epub');
  const r = run(['book', file, '-o', out, '--author', 'First Writer', '--author=Second Writer', '--lang', 'en-GB']);
  assert.equal(r.status, 0, r.stderr);
  const opf = files(out)['EPUB/package.opf'];
  assert.deepEqual([...opf.matchAll(/<dc:creator[^>]*>([^<]*)<\/dc:creator>/g)].map((m) => m[1]), ['First Writer', 'Second Writer']);
  assert.match(opf, /<dc:language>en-GB<\/dc:language>/);
  assert.deepEqual(spine(opf), ['chapter-1'], 'no cover, no cover page');
  assert.doesNotMatch(opf, /cover-image/);
});

test('no author is fine; meta.authors gives each one', () => {
  const none = path.join(tmp, 'none', 'guide.json');
  write(none, doc('Guide'));
  assert.equal(run(['book', none, '-o', path.join(tmp, 'none.epub')]).status, 0);
  assert.doesNotMatch(files(path.join(tmp, 'none.epub'))['EPUB/package.opf'], /dc:creator/);
  const many = path.join(tmp, 'many', 'guide.json');
  write(many, doc('Guide', { authors: ['One', { name: 'Two' }] }));
  assert.equal(run(['book', many, '-o', path.join(tmp, 'many.epub')]).status, 0);
  const opf = files(path.join(tmp, 'many.epub'))['EPUB/package.opf'];
  assert.deepEqual([...opf.matchAll(/<dc:creator[^>]*>([^<]*)<\/dc:creator>/g)].map((m) => m[1]), ['One', 'Two']);
});

test('a cover that is a text file, or not there, and a bad --lang or --date are usage errors with no book', () => {
  const file = path.join(tmp, 'bad', 'guide.json');
  write(file, doc('Guide'));
  const textCover = path.join(tmp, 'bad', 'cover.png');
  write(textCover, 'not an image at all, just words\n');
  const out = path.join(tmp, 'bad.epub');
  for (const extra of [['--cover', textCover], ['--cover', path.join(tmp, 'bad', 'missing.png')], ['--lang', 'not a tag'], ['--date', 'yesterday'], ['--author', '']]) {
    const r = run(['book', file, '-o', out, ...extra]);
    assert.equal(r.status, 2, `${extra.join(' ')}: ${r.stderr}`);
    assert.ok(!fs.existsSync(out), `${extra.join(' ')}: no book written`);
  }
  assert.match(run(['book', file, '-o', out, '--cover', textCover]).stderr, /is not a png or jpeg image/);
  const metaText = path.join(tmp, 'bad', 'meta.json');
  write(metaText, doc('Guide', { cover: './cover.png' }));
  const r = run(['book', metaText, '-o', out]);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /meta\.cover/);
  assert.equal(run(['book', '--check', out, '--author', 'Someone']).status, 2, '--check takes no --author');
});
