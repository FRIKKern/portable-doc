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

// The entries of a zip by name, read by their local headers: { name: Buffer }.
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

// A 1x1 png: the signature and an IHDR chunk are what the size reader needs.
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89])]);
const doc = (meta, title = 'Harbour') => JSON.stringify({ title, meta, blocks: [{ type: 'heading', level: 1, text: title }, { type: 'paragraph', text: 'Tides turn at noon.' }] });

function folder(name, meta) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.json'), doc(meta));
  fs.writeFileSync(path.join(dir, 'b.json'), doc({}, 'Moorings'));
  return dir;
}

function book(args) {
  const out = path.join(tmp, `book-${Math.random().toString(36).slice(2)}.epub`);
  const r = run(['book', ...args, '-o', out, '--verify']);
  assert.equal(r.status, 0, r.stderr);
  const entries = unzip(fs.readFileSync(out));
  return { entries, opf: entries['EPUB/package.opf'].toString('utf8') };
}

test('book of a folder with meta.author and meta.lang nb writes dc:creator and dc:language nb with no flags', () => {
  const { entries, opf } = book([folder('meta', { author: 'Kari Nordmann', lang: 'nb', date: '2026-11-30' })]);
  assert.match(opf, /<dc:creator id="creator-1">Kari Nordmann<\/dc:creator>/);
  assert.match(opf, /<dc:language>nb<\/dc:language>/);
  assert.match(opf, /<dc:date>2026-11-30<\/dc:date>/);
  assert.match(entries['EPUB/chapter-2.xhtml'].toString('utf8'), /xml:lang="nb"/, 'a chapter with no lang of its own takes the book\'s');
  assert.doesNotMatch(opf, /cover-image/);
});

test('--cover a 1x1 png adds a cover-image item and a cover page first in the spine', () => {
  const cover = path.join(tmp, 'cover.png');
  fs.writeFileSync(cover, png);
  const { entries, opf } = book([folder('covered', {}), '--cover', cover]);
  assert.match(opf, /<item id="cover-image" href="cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(opf, /<spine>\n<itemref idref="cover" linear="yes"\/>\n<itemref idref="chapter-1"\/>/);
  assert.deepEqual(entries['EPUB/cover.png'], png);
  assert.match(entries['EPUB/cover.xhtml'].toString('utf8'), /<img src="cover\.png" alt="covered" width="1" height="1"/);
  assert.match(entries['EPUB/nav.xhtml'].toString('utf8'), /<a epub:type="cover" href="cover\.xhtml">/);
});

test('meta.cover is read from the first doc\'s folder', () => {
  const dir = folder('meta-cover', { cover: './art/front.png' });
  fs.mkdirSync(path.join(dir, 'art'));
  fs.writeFileSync(path.join(dir, 'art', 'front.png'), png);
  assert.match(book([dir]).opf, /properties="cover-image"/);
});

test('--author twice gives two creators, over meta.author; --lang overrides meta.lang', () => {
  const { opf } = book([folder('authors', { author: 'Meta Name', lang: 'nb' }), '--author', 'Ada', '--author=Grace', '--lang', 'nn']);
  assert.deepEqual([...opf.matchAll(/<dc:creator[^>]*>([^<]*)</g)].map((m) => m[1]), ['Ada', 'Grace']);
  assert.match(opf, /<dc:language>nn<\/dc:language>/);
});

test('a cover that is a text file, a missing cover, a bad --lang or --date are usage errors; no author is fine', () => {
  const dir = folder('bad', {});
  const notes = path.join(tmp, 'notes.txt');
  fs.writeFileSync(notes, 'not an image');
  const out = path.join(tmp, 'bad.epub');
  const r = run(['book', dir, '-o', out, '--cover', notes]);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /not a png or jpeg/);
  assert.ok(!fs.existsSync(out), 'no book written');
  assert.equal(run(['book', dir, '-o', out, '--cover', path.join(tmp, 'gone.png')]).status, 2);
  assert.equal(run(['book', dir, '-o', out, '--lang', 'not a tag']).status, 2);
  assert.equal(run(['book', dir, '-o', out, '--date', 'yesterday']).status, 2);
  assert.equal(run(['book', dir, '-o', out, '--author']).status, 2);
  assert.doesNotMatch(book([dir]).opf, /dc:creator/);
});
