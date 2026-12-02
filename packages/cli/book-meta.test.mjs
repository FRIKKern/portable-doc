import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { takeAll } from './book-meta.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-book-meta-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Each entry of a zip by name, inflated: Map name -> utf8 text.
function unzip(bytes) {
  const out = new Map();
  let at = 0;
  while (bytes.readUInt32LE(at) === 0x04034b50) {
    const method = bytes.readUInt16LE(at + 8);
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const body = bytes.subarray(start, start + size);
    out.set(bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8'), (method === 8 ? zlib.inflateRawSync(body) : body).toString('utf8'));
    at = start + size;
  }
  return out;
}

const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
const u32 = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
// A 1x1 png, as far as its header goes.
const png = Buffer.from([0x89, ...ascii('PNG\r\n\x1a\n'), ...u32(13), ...ascii('IHDR'), ...u32(1), ...u32(1), 8, 6, 0, 0, 0, 0, 0, 0, 0]);
const doc = (title, meta) => ({ title, meta, blocks: [{ type: 'heading', level: 1, text: title }, { type: 'paragraph', text: 'Text.' }] });

function folder(name, meta) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '01-tides.json'), JSON.stringify(doc('Tides', meta)));
  fs.writeFileSync(path.join(dir, '02-boats.json'), JSON.stringify(doc('Boats', {})));
  return dir;
}

function book(args) {
  const out = path.join(tmp, `book-${Math.random().toString(36).slice(2)}.epub`);
  const r = run(['book', ...args, '-o', out, '--verify']);
  assert.equal(r.status, 0, r.stderr);
  return unzip(fs.readFileSync(out));
}

test('book of a folder takes the author and language from the first doc meta: dc:creator, dc:language nb', () => {
  const entries = book([folder('meta', { author: 'Ada Writer', lang: 'nb', date: '2026-11-30' })]);
  const opf = entries.get('EPUB/package.opf');
  assert.match(opf, /<dc:creator id="creator-1">Ada Writer<\/dc:creator>/);
  assert.match(opf, /<dc:language>nb<\/dc:language>/);
  assert.match(opf, /<dc:date>2026-11-30<\/dc:date>/);
  assert.match(opf, /unique-identifier="book-id"/);
  assert.doesNotMatch(opf, /cover/);
});

test('--cover a 1x1 png adds a cover-image item and a cover page first in the spine', () => {
  const dir = folder('cover', {});
  fs.writeFileSync(path.join(tmp, 'cover.png'), png);
  const entries = book([dir, '--cover', path.join(tmp, 'cover.png')]);
  const opf = entries.get('EPUB/package.opf');
  assert.match(opf, /<item id="cover-image" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(opf, /<item id="cover" href="cover\.xhtml" media-type="application\/xhtml\+xml" properties="svg"\/>/);
  assert.match(opf, /<spine>\n<itemref idref="cover"\/>\n<itemref idref="chapter-1"\/>/);
  assert.match(entries.get('EPUB/cover.xhtml'), /viewBox="0 0 1 1"[\s\S]*xlink:href="images\/cover\.png"/);
  assert.ok(entries.has('EPUB/images/cover.png'));
});

test('meta.cover is read from the doc folder', () => {
  const dir = folder('meta-cover', { cover: './art/front.png' });
  fs.mkdirSync(path.join(dir, 'art'));
  fs.writeFileSync(path.join(dir, 'art', 'front.png'), png);
  assert.match(book([dir]).get('EPUB/package.opf'), /properties="cover-image"/);
});

test('--author twice gives two creators, over the doc meta; --lang sets the language', () => {
  const opf = book([folder('authors', { authors: ['Doc Writer'], lang: 'nb' }), '--author', 'Ada', '--author=Ola', '--lang', 'en-GB']).get('EPUB/package.opf');
  assert.deepEqual([...opf.matchAll(/<dc:creator[^>]*>([^<]*)<\/dc:creator>/g)].map((m) => m[1]), ['Ada', 'Ola']);
  assert.match(opf, /<dc:language>en-GB<\/dc:language>/);
});

test('a cover that is a text file is a usage error, and no book is written', () => {
  fs.writeFileSync(path.join(tmp, 'cover.txt'), 'not an image\n');
  const out = path.join(tmp, 'text-cover.epub');
  const r = run(['book', folder('text-cover', {}), '-o', out, '--cover', path.join(tmp, 'cover.txt')]);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /--cover .*cover\.txt.* is not a png or jpeg image/);
  assert.equal(fs.existsSync(out), false);
  assert.equal(run(['book', folder('no-cover', {}), '-o', out, '--cover', path.join(tmp, 'missing.png')]).status, 2);
  assert.equal(run(['book', folder('bad-lang', {}), '-o', out, '--lang', 'not a tag']).status, 2);
});

test('takeAll takes every --author, as a value or after =, and stops at --', () => {
  assert.deepEqual(takeAll(['a.json', '--author', 'Ada', '--author=Ola', '--', '--author'], '--author'), { values: ['Ada', 'Ola'], rest: ['a.json', '--', '--author'] });
  assert.throws(() => takeAll(['--author'], '--author'), /needs a value/);
});
