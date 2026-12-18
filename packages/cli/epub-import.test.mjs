import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readEpub } from './epub-import.js';
import { ENTRY_CAP_MB, zip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-epub-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const text = (value) => ({ type: 'text', value });
const book = path.join(tmp, 'handbook.epub');
const headings = (blocks) => blocks.filter((b) => b.type === 'heading').map((b) => JSON.stringify(b).match(/"(?:text|value)":"([^"]+)"/)[1]);
// Every href and src in a doc, in order.
const addresses = (doc) => [...JSON.stringify(doc).matchAll(/"(?:href|src)":"([^"]+)"/g)].map((m) => m[1]);

// A two-doc folder written as a book: the first doc links to a heading of the second and has a local image.
before(() => {
  const dir = path.join(tmp, 'docs');
  fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'img', 'map.png'), png);
  fs.writeFileSync(path.join(dir, 'a-first.json'), JSON.stringify({
    title: 'First',
    meta: { lang: 'nb' },
    blocks: [
      { type: 'heading', level: 2, text: 'Start' },
      { type: 'paragraph', content: [text('See '), { type: 'wikilink', target: 'Second#Later', children: [text('later')] }, text('.')] },
      { type: 'image', src: './img/map.png', alt: 'Map' },
    ],
  }));
  fs.writeFileSync(path.join(dir, 'b-second.json'), JSON.stringify({ title: 'Second', blocks: [{ type: 'heading', level: 2, text: 'Later' }, { type: 'paragraph', text: 'The tide turns.' }] }));
  const r = run(['book', dir, '-o', book, '--title', 'Handbook']);
  assert.equal(r.status, 0, r.stderr);
});

test('import book.epub -o: one valid doc of both chapters in spine order, the book title and language, the image beside it, the cross-chapter link an #anchor', () => {
  const out = path.join(tmp, 'one', 'hand.json');
  fs.mkdirSync(path.dirname(out));
  const r = run(['import', book, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Handbook');
  assert.equal(doc.meta.lang, 'nb');
  assert.deepEqual(headings(doc.blocks).filter((h) => h === 'Start' || h === 'Later'), ['Start', 'Later']);
  const list = addresses(doc);
  assert.ok(list.includes('#later'), `a link to the other chapter's heading: ${list}`);
  const image = list.find((a) => a.startsWith('./hand-images/'));
  assert.ok(image, `an image beside the doc: ${list}`);
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'one', image)), png);
  assert.ok(!list.some((a) => /\.xhtml/.test(a)), 'no address left pointing into the book');
  const v = run(['validate', out]);
  assert.equal(v.status, 0, v.stdout + v.stderr);
});

test('import book.epub --split -o folder: one doc per chapter, the cross-chapter link to the other doc', () => {
  const out = path.join(tmp, 'split');
  const r = run(['import', book, '--split', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(out).filter((f) => f.endsWith('.json')).sort(), ['01-first.json', '02-second.json']);
  const first = JSON.parse(fs.readFileSync(path.join(out, '01-first.json'), 'utf8'));
  const second = JSON.parse(fs.readFileSync(path.join(out, '02-second.json'), 'utf8'));
  assert.equal(first.title, 'First');
  assert.equal(second.title, 'Second');
  assert.ok(addresses(first).includes('./02-second.json#later'), String(addresses(first)));
  assert.ok(headings(second.blocks).includes('Later'));
  assert.ok(fs.existsSync(path.join(out, '01-first-images')), 'the chapter image is written beside its doc');
});

const container = '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';

test('a book with META-INF/encryption.xml is refused as DRM-protected, exit 2', () => {
  const file = path.join(tmp, 'locked.epub');
  fs.writeFileSync(file, zip([
    { name: 'mimetype', data: 'application/epub+zip', store: true },
    { name: 'META-INF/container.xml', data: container },
    { name: 'META-INF/encryption.xml', data: '<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"/>' },
  ]));
  const r = run(['import', file, '-o', path.join(tmp, 'locked.json')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /DRM-protected/);
  assert.ok(!fs.existsSync(path.join(tmp, 'locked.json')));
});

test('a zip bomb is refused by the reader limits, exit 2', () => {
  const file = path.join(tmp, 'bomb.epub');
  fs.writeFileSync(file, zip([
    { name: 'mimetype', data: 'application/epub+zip', store: true },
    { name: 'META-INF/container.xml', data: container },
    { name: 'EPUB/chapter-1.xhtml', data: Buffer.alloc((ENTRY_CAP_MB + 1) * 1024 * 1024) },
  ]));
  const r = run(['import', file, '-o', path.join(tmp, 'bomb.json')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, new RegExp(`inflates past ${ENTRY_CAP_MB} MB`));
});

test('a package file holding a long name with no = after it, many tag openers with no > or closer, or a title of many < is read in linear time', () => {
  // An attribute name was tried again from each character of a run of name characters; an <itemref or a <dc:...>
  // with no > or closer after it, and a < with no > in a title, read on to the file's end from each one.
  // Each took seconds.
  const opf = (metadata, manifest = '', tail = '') =>
    `<package><metadata>${metadata}</metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>${manifest}</manifest><spine><itemref idref="c1"/>${tail}`;
  const read = (packageFile) =>
    underBudget(200, () => readEpub(zip([
      { name: 'mimetype', data: 'application/epub+zip', store: true },
      { name: 'META-INF/container.xml', data: container },
      { name: 'EPUB/package.opf', data: packageFile },
      { name: 'EPUB/c1.xhtml', data: '<html><body><p>The tide turns.</p></body></html>' },
    ])));
  const name = read(opf('<dc:title>Tide</dc:title><dc:creator>A &amp; B</dc:creator>', `<item ${'a'.repeat(60_000)}/>`));
  assert.equal(name.title, 'Tide');
  assert.deepEqual(name.meta, { author: 'A & B' });
  assert.equal(name.chapters.length, 1);
  assert.equal(read(opf('<dc:title>Tide</dc:title>', '', '<itemref'.repeat(40_000))).chapters.length, 1);
  assert.equal(read(opf(`<dc:title>Tide</dc:title>${'<dc:date'.repeat(40_000)}`)).title, 'Tide');
  assert.equal(read(opf('<dc:title>'.repeat(40_000))).title, undefined);
  assert.equal(read(opf(`<dc:title>Tide ${'<'.repeat(60_000)}</dc:title>`)).title, `Tide ${'<'.repeat(60_000)}`);
  assert.equal(read(opf(`<dc:title>Tide<!--${'<!--'.repeat(30_000)}</dc:title>`)).title, `Tide<!--${'<!--'.repeat(30_000)}`);
  assert.equal(read(opf(`<dc:title>Tide${'<b>'.repeat(20_000)} Pool${'<'.repeat(20_000)}</dc:title>`)).title, `Tide Pool${'<'.repeat(20_000)}`);
});

test("a title's tags are dropped up to the next >, so a comment holding a < leaves only the words around it", () => {
  const read = (title) =>
    readEpub(zip([
      { name: 'mimetype', data: 'application/epub+zip', store: true },
      { name: 'META-INF/container.xml', data: container },
      { name: 'EPUB/package.opf', data: `<package><metadata><dc:title>${title}</dc:title></metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>` },
      { name: 'EPUB/c1.xhtml', data: '<html><body><p>The tide turns.</p></body></html>' },
    ])).title;
  assert.equal(read('Tide<!-- <x --> Pool'), 'Tide Pool');
  assert.equal(read('<i>Tide</i> <b>Pool</b>'), 'Tide Pool');
  assert.equal(read('Tide &lt; Pool'), 'Tide < Pool');
  assert.equal(read('Tide < Pool'), 'Tide < Pool');
});
