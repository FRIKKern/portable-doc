import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { checkEpub } from './epub-check.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-book-meta-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The entries of a zip as { name: text }, read by their local headers.
function unzip(bytes) {
  const out = {};
  let at = 0;
  while (bytes.readUInt32LE(at) === 0x04034b50) {
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const body = bytes.subarray(start, start + size);
    out[bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8')] = (bytes.readUInt16LE(at + 8) === 8 ? zlib.inflateRawSync(body) : body).toString('latin1');
    at = start + size;
  }
  return out;
}

// A 1x1 png: the signature and an IHDR chunk are all imageSize reads.
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])]);
const doc = (title, meta) => JSON.stringify({ title, meta, blocks: [{ type: 'heading', level: 1, text: title }, { type: 'paragraph', text: 'Words.' }] });

let made = 0;
function book(args) {
  const out = path.join(tmp, `book-${++made}.epub`);
  const r = run(['book', ...args, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const bytes = fs.readFileSync(out);
  assert.deepEqual(checkEpub(bytes), [], 'the book passes book --check');
  return unzip(bytes);
}

test('book of a folder with meta.author and meta.lang nb: dc:creator and dc:language nb, no flags', () => {
  const dir = path.join(tmp, 'notes');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'a.json'), doc('First', { author: 'Kari Nordmann', lang: 'nb', date: '2026-11-30' }));
  fs.writeFileSync(path.join(dir, 'b.json'), doc('Second'));
  const opf = book([dir])['EPUB/package.opf'];
  assert.match(opf, /<dc:creator id="creator-1">Kari Nordmann<\/dc:creator>/);
  assert.match(opf, /<dc:language>nb<\/dc:language>/);
  assert.match(opf, /<dc:date>2026-11-30<\/dc:date>/);
  assert.doesNotMatch(opf, /cover/);
});

test('--cover a 1x1 png: a cover-image item and a cover page first in the spine', () => {
  const dir = path.join(tmp, 'covered');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'cover.png'), png);
  fs.writeFileSync(path.join(dir, 'guide.json'), doc('Guide'));
  const files = book([path.join(dir, 'guide.json'), '--cover', path.join(dir, 'cover.png')]);
  const opf = files['EPUB/package.opf'];
  assert.match(opf, /<item id="cover-image" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(opf, /<meta name="cover" content="cover-image"\/>/);
  assert.deepEqual([...opf.matchAll(/<itemref idref="([^"]+)"/g)].map((m) => m[1]), ['cover', 'chapter-1']);
  assert.match(files['EPUB/cover.xhtml'], /<img role="doc-cover" src="images\/cover\.png" alt="Guide" width="1" height="1"\/>/);
  assert.match(files['EPUB/nav.xhtml'], /<a epub:type="cover" href="cover\.xhtml">Cover<\/a>/);
  assert.equal(files['EPUB/images/cover.png'], png.toString('latin1'));
});

test('meta.cover, a path from the doc, is the cover when no --cover is given', () => {
  const dir = path.join(tmp, 'meta-cover');
  fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'img', 'front.png'), png);
  fs.writeFileSync(path.join(dir, 'guide.json'), doc('Guide', { cover: './img/front.png' }));
  assert.match(book([path.join(dir, 'guide.json')])['EPUB/package.opf'], /properties="cover-image"/);
});

test('--author twice gives two creators, and --lang and --date win over meta', () => {
  const file = path.join(tmp, 'two.json');
  fs.writeFileSync(file, doc('Two', { author: 'Meta Writer', lang: 'nb', date: '2020-01-01' }));
  const files = book([file, '--author', 'Ada', '--author=Grace', '--lang', 'nn', '--date', '2026-12-01']);
  const opf = files['EPUB/package.opf'];
  assert.deepEqual([...opf.matchAll(/<dc:creator[^>]*>([^<]*)<\/dc:creator>/g)].map((m) => m[1]), ['Ada', 'Grace']);
  assert.match(opf, /<dc:language>nn<\/dc:language>/);
  assert.match(opf, /<dc:date>2026-12-01<\/dc:date>/);
});

test('a cover that is a text file is a usage error, and so is a --lang that is no language tag', () => {
  const file = path.join(tmp, 'plain.json');
  fs.writeFileSync(file, doc('Plain'));
  const notImage = path.join(tmp, 'cover.txt');
  fs.writeFileSync(notImage, 'not an image\n');
  const out = path.join(tmp, 'never.epub');
  const r = run(['book', file, '-o', out, '--cover', notImage]);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /--cover .*cover\.txt is not a png or jpeg image/);
  assert.equal(fs.existsSync(out), false);
  assert.equal(run(['book', file, '-o', out, '--lang', 'not a tag']).status, 2);
});

test('meta.cover outside the doc\'s folder (../, a symlink out) is never read: no cover, and a line says so', { skip: process.platform === 'win32' }, () => {
  const dir = path.join(tmp, 'cover-out');
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'secret.png'), png);
  fs.symlinkSync(path.join(dir, 'secret.png'), path.join(dir, 'docs', 'link.png'));
  for (const cover of ['../secret.png', './link.png']) {
    fs.writeFileSync(path.join(dir, 'docs', 'guide.json'), doc('Guide', { cover }));
    const out = path.join(tmp, `book-${++made}.epub`);
    const r = run(['book', path.join(dir, 'docs', 'guide.json'), '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /meta\.cover .* is not a file in the doc's folder; no cover/);
    assert.doesNotMatch(unzip(fs.readFileSync(out))['EPUB/package.opf'], /cover/);
  }
});
