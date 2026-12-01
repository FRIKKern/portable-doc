import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { crc32 } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-book-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The entries of a zip, in order, read by their local headers and inflated with node:zlib: [{ name, method, data }].
function unzip(bytes) {
  const out = [];
  let at = 0;
  while (bytes.readUInt32LE(at) === 0x04034b50) {
    const method = bytes.readUInt16LE(at + 8);
    const crc = bytes.readUInt32LE(at + 14);
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const name = bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8');
    const body = bytes.subarray(start, start + size);
    const data = method === 8 ? zlib.inflateRawSync(body) : body;
    assert.equal(crc32(data), crc, `${name}: CRC32`);
    out.push({ name, method, data });
    at = start + size;
  }
  assert.equal(bytes.readUInt32LE(at), 0x02014b50, 'the central directory follows the entries');
  return out;
}

// Well-formed XML, as far as a tag-balance reader sees it: each open tag closed in order, no stray < or &.
function wellFormed(xml, name) {
  const body = xml.replace(/^<\?xml[^>]*\?>\s*/, '').replace(/^<!DOCTYPE html>\s*/, '').replace(/<!--[\s\S]*?-->/g, '');
  const stack = [];
  const tag = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/g;
  let last = 0;
  for (const m of body.matchAll(tag)) {
    const text = body.slice(last, m.index);
    assert.doesNotMatch(text, /<|&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/, `${name}: stray < or & before ${m[0]}`);
    last = m.index + m[0].length;
    if (m[1]) assert.equal(stack.pop(), m[2], `${name}: </${m[2]}> closes another tag`);
    else if (!m[4]) stack.push(m[2]);
  }
  assert.doesNotMatch(body.slice(last), /</, `${name}: a tag the reader cannot parse`);
  assert.deepEqual(stack, [], `${name}: tags left open`);
}

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const text = (value) => [{ type: 'text', value }];
const guide = {
  title: 'Harbour guide',
  meta: { lang: 'nb' },
  blocks: [
    { type: 'heading', level: 1, text: 'Tides' },
    { type: 'paragraph', text: 'The tide turns at noon & again at night.' },
    { type: 'heading', level: 2, text: 'Moorings' },
    { type: 'image', src: './img/map.png', alt: 'Map' },
    { type: 'image', src: 'https://example.com/boat.png', alt: 'Boat' },
    { type: 'callout', tone: 'success', title: 'Note', collapsible: true, content: text('Bring rope') },
  ],
};

test('book writes an EPUB 3: mimetype first and stored, container, package, nav from the headings, XHTML chapters, images packed', () => {
  fs.mkdirSync(path.join(tmp, 'one', 'img'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'one', 'img', 'map.png'), png);
  const file = path.join(tmp, 'one', 'guide.json');
  fs.writeFileSync(file, JSON.stringify(guide));
  const out = path.join(tmp, 'guide.epub');
  const r = run(['book', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const entries = unzip(fs.readFileSync(out));
  const get = (name) => entries.find((e) => e.name === name)?.data.toString('utf8');
  assert.deepEqual([entries[0].name, entries[0].method, entries[0].data.toString()], ['mimetype', 0, 'application/epub+zip']);
  const opfPath = get('META-INF/container.xml').match(/full-path="([^"]+)"/)[1];
  const opf = get(opfPath);
  assert.ok(opf, 'container.xml points at the package');
  assert.match(opf, /<dc:title>Harbour guide<\/dc:title>/);
  assert.match(opf, /<dc:language>nb<\/dc:language>/);
  assert.match(opf, /<meta property="dcterms:modified">\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ<\/meta>/);
  assert.match(opf, /properties="nav"/);
  assert.match(opf, /<itemref idref="chapter-1"\/>/);
  const nav = get('EPUB/nav.xhtml');
  assert.match(nav, /<nav epub:type="toc"/);
  assert.match(nav, /<a href="chapter-1\.xhtml">Harbour guide<\/a><ol><li><a href="chapter-1\.xhtml#tides">Tides<\/a><ol><li><a href="chapter-1\.xhtml#moorings">Moorings<\/a><\/li><\/ol><\/li><\/ol>/);
  const chapter = get('EPUB/chapter-1.xhtml');
  assert.match(chapter, /xml:lang="nb"/);
  assert.match(chapter, /<h1 id="tides">Tides<\/h1>/);
  assert.match(chapter, /<link rel="stylesheet" type="text\/css" href="style\.css"\/>/);
  assert.match(chapter, /src="\.\/images\/image-1\.png"/);
  assert.match(chapter, /src="https:\/\/example\.com\/boat\.png"/, 'a web image stays a link');
  assert.match(chapter, /<details open="open"/);
  assert.deepEqual(entries.find((e) => e.name === 'EPUB/images/image-1.png').data, png);
  assert.match(opf, /href="images\/image-1\.png" media-type="image\/png"/);
  assert.ok(get('EPUB/style.css').length > 0, 'the surface stylesheet is packed');
  for (const name of ['META-INF/container.xml', opfPath, 'EPUB/nav.xhtml', 'EPUB/chapter-1.xhtml']) wellFormed(get(name), name);
});

test('book of a folder: one chapter per doc in file-name order, each in the nav, --title names the book', () => {
  const dir = path.join(tmp, 'docs');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'b-second.json'), JSON.stringify({ title: 'Second', blocks: [{ type: 'heading', level: 2, text: 'Later' }] }));
  fs.writeFileSync(path.join(dir, 'a-first.json'), JSON.stringify([{ type: 'heading', level: 2, text: 'Start' }, { type: 'paragraph', text: 'Hello' }]));
  const out = path.join(tmp, 'handbook.epub');
  const r = run(['book', dir, '-o', out, '--title', 'Handbook']);
  assert.equal(r.status, 0, r.stderr);
  const entries = unzip(fs.readFileSync(out));
  const get = (name) => entries.find((e) => e.name === name)?.data.toString('utf8');
  assert.match(get('EPUB/package.opf'), /<dc:title>Handbook<\/dc:title>/);
  assert.match(get('EPUB/package.opf'), /<dc:language>en<\/dc:language>/);
  assert.match(get('EPUB/chapter-1.xhtml'), /Start/);
  assert.match(get('EPUB/chapter-2.xhtml'), /Later/);
  const nav = get('EPUB/nav.xhtml');
  assert.match(nav, /<a href="chapter-1\.xhtml">a-first<\/a><ol><li><a href="chapter-1\.xhtml#start">Start<\/a>/);
  assert.match(nav, /<a href="chapter-2\.xhtml">Second<\/a><ol><li><a href="chapter-2\.xhtml#later">Later<\/a>/);
  for (const e of entries.filter((e) => /\.(xhtml|opf|xml)$/.test(e.name))) wellFormed(e.data.toString('utf8'), e.name);
});

test('book refuses an invalid doc without --force, and needs -o', () => {
  const bad = path.join(tmp, 'bad.json');
  fs.writeFileSync(bad, JSON.stringify([5]));
  const out = path.join(tmp, 'bad.epub');
  const r = run(['book', bad, '-o', out]);
  assert.equal(r.status, 1, r.stderr);
  assert.ok(!fs.existsSync(out), 'no book written');
  assert.equal(run(['book', bad]).status, 2);
  assert.equal(run(['book', '-', '-o', out]).status, 2);
});
