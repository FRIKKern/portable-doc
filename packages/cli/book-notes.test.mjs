import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { unzip, zip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-book-notes-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const soil = (alt) => ({
  title: 'Soil',
  blocks: [
    { type: 'heading', level: 1, text: 'Ground' },
    { type: 'paragraph', text: 'Soil is alive[1] and deep[2]. Worms[1] help.' },
    { type: 'image', src: './map.png', ...(alt === undefined ? {} : { alt }) },
    { type: 'footnote', notes: [{ id: 'a', text: 'Mostly microbes & fungi.' }, { id: 'b', text: 'Loam holds water.' }] },
  ],
});
let book;
let entries;
const get = (list, name) => list.find((e) => e.name === name)?.data.toString('utf8');

// A book of `docs` ({ name: doc }) in its own folder, a png beside them: its path, after book wrote it with exit 0.
function write(dir, docs, args = []) {
  fs.mkdirSync(path.join(tmp, dir));
  fs.writeFileSync(path.join(tmp, dir, 'map.png'), png);
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(tmp, dir, name), JSON.stringify(doc));
  const out = path.join(tmp, `${dir}.epub`);
  const r = run(['book', path.join(tmp, dir, Object.keys(docs).length === 1 ? Object.keys(docs)[0] : ''), '-o', out, ...args]);
  assert.equal(r.status, 0, r.stderr);
  return out;
}

before(() => {
  book = write('one', { 'soil.json': soil('Map of the field') });
  entries = unzip(fs.readFileSync(book));
});

test('book writes each [n] marker as a noteref to an aside footnote with a link back, each target found', () => {
  const chapter = get(entries, 'EPUB/chapter-1.xhtml');
  const refs = [...chapter.matchAll(/<a epub:type="noteref" role="doc-noteref" id="([^"]+)" href="#(fn-\d+)">\[(\d+)\]<\/a>/g)].map((m) => m.slice(1));
  assert.deepEqual(refs, [['fnref-1', 'fn-1', '1'], ['fnref-2', 'fn-2', '2'], ['fnref-1-2', 'fn-1', '1']]);
  assert.match(chapter, /alive<a epub:type="noteref"/, 'the marker stays after the word it follows');
  for (const [n, words] of [[1, 'Mostly microbes &#38; fungi.'], [2, 'Loam holds water.']]) {
    const aside = chapter.match(new RegExp(`<aside epub:type="footnote" role="doc-footnote" id="fn-${n}"[^>]*>(.*?)</aside>`));
    assert.ok(aside, `fn-${n} is an aside footnote: ${chapter}`);
    assert.equal(aside[1], `<p><a href="#fnref-${n}" role="doc-backlink">${n}.</a> ${words}</p>`);
  }
  assert.doesNotMatch(chapter, /<ol class="bp-footnote">/, 'no plain numbered list left at the end');
  assert.match(chapter, /<section epub:type="chapter" role="doc-chapter" aria-label="Soil">/);
});

test('the nav holds landmarks to the contents and the start; one chapter has no page list', () => {
  const nav = get(entries, 'EPUB/nav.xhtml');
  const landmarks = nav.match(/<nav epub:type="landmarks"[^>]*>([\s\S]*?)<\/nav>/);
  assert.ok(landmarks, nav);
  assert.deepEqual([...landmarks[1].matchAll(/<a epub:type="(\w+)" href="([^"]+)">/g)].map((m) => [m[1], m[2]]), [['toc', 'nav.xhtml#toc'], ['bodymatter', 'chapter-1.xhtml']]);
  assert.doesNotMatch(nav, /page-list/);
});

test('the package carries the accessibility metadata, alternativeText when every image has alt', () => {
  const opf = get(entries, 'EPUB/package.opf');
  const meta = (p) => [...opf.matchAll(new RegExp(`<meta property="schema:${p}">([^<]*)</meta>`, 'g'))].map((m) => m[1]);
  assert.deepEqual(meta('accessMode'), ['textual', 'visual']);
  assert.deepEqual(meta('accessModeSufficient'), ['textual']);
  assert.deepEqual(meta('accessibilityFeature'), ['structuralNavigation', 'tableOfContents', 'alternativeText', 'readingOrder']);
  assert.deepEqual(meta('accessibilityHazard'), ['none']);
  assert.equal(meta('accessibilitySummary').length, 1);
  assert.match(meta('accessibilitySummary')[0], /pop-up notes/);
});

test('book --check passes the book and fails a copy whose noteref names no note, or whose landmark has no type', () => {
  const ok = run(['book', '--check', book]);
  assert.equal(ok.status, 0, ok.stderr);
  const broken = (file, name, change) => {
    const out = path.join(tmp, file);
    fs.writeFileSync(out, zip(entries.map((e) => ({ name: e.name, data: e.name === name ? change(e.data.toString('utf8')) : e.data, store: e.name === 'mimetype' }))));
    return run(['book', '--check', out]);
  };
  const note = broken('note.epub', 'EPUB/chapter-1.xhtml', (t) => t.replace('href="#fn-2"', 'href="#fn-9"'));
  assert.equal(note.status, 1, note.stderr);
  assert.match(note.stderr, /EPUB\/chapter-1\.xhtml: noteref #fn-9: EPUB\/chapter-1\.xhtml has no id "fn-9"\n/);
  const plain = broken('plain.epub', 'EPUB/chapter-1.xhtml', (t) => t.replace('<aside epub:type="footnote" role="doc-footnote" id="fn-2"', '<aside id="fn-2"'));
  assert.equal(plain.status, 1, plain.stderr);
  assert.match(plain.stderr, /noteref #fn-2: the element it names is not marked epub:type="footnote"/);
  const mark = broken('mark.epub', 'EPUB/nav.xhtml', (t) => t.replace('<a epub:type="bodymatter" href="chapter-1.xhtml">', '<a href="chapter-9.xhtml">'));
  assert.equal(mark.status, 1, mark.stderr);
  assert.match(mark.stderr, /landmark chapter-9\.xhtml has no epub:type/);
  assert.match(mark.stderr, /link chapter-9\.xhtml: EPUB\/chapter-9\.xhtml is not in the book/);
});

test('alternativeText is left out when one image has no alt; a book of two chapters has a page list from the headings', () => {
  const out = write('two', { 'a.json': soil('Map of the field'), 'b.json': soil() }, ['--force', '--verify']);
  const list = unzip(fs.readFileSync(out));
  const opf = get(list, 'EPUB/package.opf');
  assert.doesNotMatch(opf, /alternativeText/);
  assert.match(opf, /<meta property="schema:accessModeSufficient">textual,visual<\/meta>/);
  const pages = get(list, 'EPUB/nav.xhtml').match(/<nav epub:type="page-list"[^>]*>([\s\S]*?)<\/nav>/);
  assert.ok(pages, 'a page list');
  assert.deepEqual([...pages[1].matchAll(/<a href="([^"]+)">(\d+)<\/a>/g)].map((m) => [m[1], m[2]]), [
    ['chapter-1.xhtml', '1'],
    ['chapter-1.xhtml#ground', '2'],
    ['chapter-2.xhtml', '3'],
    ['chapter-2.xhtml#ground', '4'],
  ]);
});
