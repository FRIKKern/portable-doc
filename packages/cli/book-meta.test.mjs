import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { unzip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-book-meta-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// A real 1x1 png.
const onePixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const get = (entries, name) => entries.find((e) => e.name === name)?.data.toString('utf8');

// A folder of two docs, the first with front matter `meta`: its path.
function folder(name, meta) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ title: 'Tides', meta, blocks: [{ type: 'heading', level: 1, text: 'Tides' }, { type: 'paragraph', text: 'Høyvann ved middag.' }] }));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify({ title: 'Moorings', blocks: [{ type: 'paragraph', text: 'Fortøy godt.' }] }));
  return dir;
}

// The book `args` writes to `out`, exit 0, as its zip entries.
function book(out, args) {
  const r = run(['book', ...args, '-o', out, '--verify']);
  assert.equal(r.status, 0, r.stderr);
  return unzip(fs.readFileSync(out));
}

test('book of a folder with meta.author, meta.lang nb and meta.date: dc:creator, dc:language nb and dc:date, no flags', () => {
  const entries = book(path.join(tmp, 'front.epub'), [folder('front', { author: 'Ada Lovelace', lang: 'nb', date: '2026-11-30' })]);
  const opf = get(entries, 'EPUB/package.opf');
  assert.match(opf, /<dc:creator>Ada Lovelace<\/dc:creator>/);
  assert.match(opf, /<dc:language>nb<\/dc:language>/);
  assert.match(opf, /<dc:date>2026-11-30<\/dc:date>/);
  assert.doesNotMatch(opf, /cover/, 'no cover without --cover or meta.cover');
  assert.match(get(entries, 'EPUB/chapter-1.xhtml'), /xml:lang="nb"/);
});

test('--cover a 1x1 png: a cover-image item, a cover page first in the spine, a cover landmark; --lang and --date win over meta', () => {
  const cover = path.join(tmp, 'cover.png');
  fs.writeFileSync(cover, onePixel);
  const entries = book(path.join(tmp, 'covered.epub'), [folder('covered', { authors: ['Ada', 'Ole'], lang: 'nb', date: '2026-11-30' }), '--cover', cover, '--lang', 'pt-BR', '--date', '2026-12-01']);
  const opf = get(entries, 'EPUB/package.opf');
  assert.match(opf, /<item id="cover-image" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(opf, /<item id="cover" href="cover\.xhtml" media-type="application\/xhtml\+xml"\/>/);
  assert.match(opf, /<spine>\n<itemref idref="cover"\/>\n<itemref idref="chapter-1"\/>/);
  assert.match(opf, /<dc:language>pt-BR<\/dc:language>/);
  assert.match(opf, /<dc:date>2026-12-01<\/dc:date>/);
  assert.deepEqual([...opf.matchAll(/<dc:creator>([^<]*)<\/dc:creator>/g)].map((m) => m[1]), ['Ada', 'Ole'], 'meta.authors, one creator each');
  assert.deepEqual(entries.find((e) => e.name === 'EPUB/images/cover.png').data, onePixel);
  assert.match(get(entries, 'EPUB/cover.xhtml'), /<img role="doc-cover" src="images\/cover\.png" alt="covered" width="1" height="1"\/>/);
  assert.match(get(entries, 'EPUB/nav.xhtml'), /<a epub:type="cover" href="cover\.xhtml">Cover<\/a>/);
});

test('--author twice gives two creators, over meta.author; meta.cover is read from beside the first doc', () => {
  const dir = folder('authors', { author: 'Someone Else', cover: './art/front.png' });
  fs.mkdirSync(path.join(dir, 'art'));
  fs.writeFileSync(path.join(dir, 'art', 'front.png'), onePixel);
  const entries = book(path.join(tmp, 'authors.epub'), [dir, '--author', 'Ada', '--author=Ole Nordmann']);
  const opf = get(entries, 'EPUB/package.opf');
  assert.deepEqual([...opf.matchAll(/<dc:creator>([^<]*)<\/dc:creator>/g)].map((m) => m[1]), ['Ada', 'Ole Nordmann']);
  assert.match(opf, /properties="cover-image"/);
  assert.match(opf, /<dc:language>en<\/dc:language>/, 'no lang anywhere: en');
});

test('a cover that is a text file, or not there, is a usage error and writes no book', () => {
  const dir = folder('bad-cover', {});
  const text = path.join(tmp, 'cover.txt');
  fs.writeFileSync(text, 'not an image\n');
  const out = path.join(tmp, 'bad-cover.epub');
  const r = run(['book', dir, '-o', out, '--cover', text]);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /--cover .*cover\.txt is not a png or jpeg image/);
  assert.equal(fs.existsSync(out), false);
  const missing = run(['book', dir, '-o', out, '--cover', path.join(tmp, 'nowhere.png')]);
  assert.equal(missing.status, 2, missing.stderr);
  assert.match(missing.stderr, /cannot read: no such file/);
  assert.equal(fs.existsSync(out), false);
});

test('--author with no name, a bad --lang or a bad --date is a usage error; --check takes none of them', () => {
  const dir = folder('bad-flags', {});
  const out = path.join(tmp, 'bad-flags.epub');
  for (const args of [['--author', ''], ['--lang', 'not a tag'], ['--date', 'yesterday']]) {
    const r = run(['book', dir, '-o', out, ...args]);
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stderr}`);
  }
  assert.equal(fs.existsSync(out), false);
  const r = run(['book', '--check', out, '--author', 'Ada']);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /--check reads a book; it takes no/);
});
