// The book tool and render's man format: the EPUB portable-doc book writes for the same docs saved as
// files, its book --check passing; a cover and an author; the man page render --format man prints.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { checkEpub } from '../cli/epub-check.js';
import { unzip } from '../cli/zip.js';
import { MAX_REPLY_BYTES, callTool } from './tools.js';

const BIN = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-book-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Synthetic: two chapters, headings for the contents list, a [[wikilink]] from one to the other (linked as book links it).
const para = (id, text) => ({ id, type: 'paragraph', text });
const h = (id, level, text) => ({ id, type: 'heading', level, text });
const DOCS = [
  { name: 'a-intro.json', doc: { title: 'Intro', blocks: [h('tides', 2, 'Tides'), para('p1', 'Tides turn twice a day & boats wait.'), h('charts', 3, 'Charts'), para('p2', 'See [[Harbour]] next.')] } },
  { name: 'b-harbour.json', doc: { title: 'Harbour', blocks: [h('moor', 2, 'Mooring'), para('p3', 'Tie up at the pier.')] } },
];
// A 1x1 png.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const cli = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });
const book = async (args) => {
  const reply = await callTool({}, 'book', { docs: DOCS, ...args });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};
const text = (entries, name) => entries.find((e) => e.name === name).data.toString('utf8');
// The package without its time, the one thing two runs of the same book differ in.
const timeless = (opf) => opf.replace(/<meta property="dcterms:modified">[^<]*<\/meta>/, '');
const spine = (opf) => [...opf.matchAll(/<itemref idref="([^"]+)"\/>/g)].map((m) => m[1]);

test('book gives the EPUB portable-doc book writes for the same docs saved as files, and book --check passes it', async () => {
  const folder = path.join(tmp, 'docs');
  fs.mkdirSync(folder);
  for (const { name, doc } of DOCS) fs.writeFileSync(path.join(folder, name), JSON.stringify(doc));
  const out = path.join(tmp, 'cli.epub');
  const r = cli('book', folder, '-o', out, '--title', 'Harbour guide');
  assert.equal(r.status, 0, r.stderr);
  const want = unzip(fs.readFileSync(out));

  const got = await book({ title: 'Harbour guide' });
  const bytes = Buffer.from(got.epub, 'base64');
  assert.equal(got.bytes, bytes.length);
  assert.equal(got.chapters, 2);
  const entries = unzip(bytes);
  assert.deepEqual(entries.map((e) => e.name), want.map((e) => e.name));
  const opf = text(entries, 'EPUB/package.opf');
  assert.deepEqual(spine(opf), ['chapter-1', 'chapter-2']);
  assert.equal(timeless(opf), timeless(text(want, 'EPUB/package.opf')));
  for (const e of want.filter((e) => e.name !== 'EPUB/package.opf')) assert.ok(e.data.equals(entries.find((g) => g.name === e.name).data), e.name);
  assert.match(text(entries, 'EPUB/nav.xhtml'), /chapter-1\.xhtml#tides/);

  const file = path.join(tmp, 'mcp.epub');
  fs.writeFileSync(file, bytes);
  const check = cli('book', '--check', file);
  assert.equal(check.status, 0, check.stderr);
});

test('a cover data URI adds the cover item, author is the creator and lang the language', async () => {
  const got = await book({ title: 'Harbour guide', author: 'A. Writer', lang: 'nb', cover: PNG });
  const bytes = Buffer.from(got.epub, 'base64');
  assert.deepEqual(checkEpub(bytes), []);
  const entries = unzip(bytes);
  const opf = text(entries, 'EPUB/package.opf');
  assert.match(opf, /<item id="cover" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(opf, /<dc:creator>A\. Writer<\/dc:creator>/);
  assert.match(opf, /<dc:language>nb<\/dc:language>/);
  assert.ok(entries.find((e) => e.name === 'EPUB/images/cover.png').data.equals(Buffer.from(PNG.split(',')[1], 'base64')));
});

test('book refuses a cover that is not a png or jpeg data URI, one over the cap, repeated names and a broken doc', async () => {
  await assert.rejects(callTool({}, 'book', { docs: DOCS, cover: 'https://example.com/c.png' }), invalid(/cover must be a data:image\/png/));
  await assert.rejects(callTool({}, 'book', { docs: DOCS, cover: `data:image/png;base64,${Buffer.alloc(3 * 1024 * 1024).toString('base64')}` }), invalid(/bytes decoded, over the/));
  await assert.rejects(callTool({}, 'book', { docs: [DOCS[0], DOCS[0]] }), invalid(/docs\[1\] repeats the name/));
  await assert.rejects(callTool({}, 'book', { docs: [] }), invalid(/docs must hold 1 to 50/));
  const broken = await callTool({}, 'book', { docs: [DOCS[0], { name: 'x.json', doc: { blocks: [{ type: 'heading', level: 9, text: 'x' }] } }] });
  assert.equal(broken.isError, true);
  assert.match(broken.structuredContent.error, /^docs\[1\] \(x\.json\) does not validate/);
});

test('a book over the size one reply may carry is refused, naming its size', async () => {
  // Random text deflates little: two chapters of it are well over MAX_REPLY_BYTES once in base64.
  const noise = (seed) => crypto.createHash('sha256').update(seed).digest('hex') + crypto.randomBytes(4_500_000).toString('base64');
  const docs = ['a', 'b'].map((n) => ({ name: `${n}.json`, doc: { blocks: [para(`p-${n}`, noise(n))] } }));
  const reply = await callTool({}, 'book', { docs });
  assert.equal(reply.isError, true);
  const m = /^the book reply would be (\d+) bytes, over the (\d+)/.exec(reply.structuredContent.error);
  assert.ok(m, reply.structuredContent.error);
  assert.ok(Number(m[1]) > MAX_REPLY_BYTES);
});

test('render format man equals render --format man, with name and man_section; those are for man alone', async () => {
  const doc = { title: 'Tool', meta: { version: '2.0' }, blocks: [h('t', 1, 'tool'), para('p', 'make pages'), h('o', 2, 'OPTIONS'), para('q', 'Use -v for more.')] };
  const printed = (...flags) => {
    const r = spawnSync(process.execPath, [BIN, 'render', '--format', 'man', ...flags], { input: JSON.stringify(doc), encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  const man = async (args) => (await callTool({}, 'render', { doc, format: 'man', ...args })).structuredContent.man;
  assert.equal(await man({}), printed());
  assert.equal(await man({ name: 'tool', man_section: 8 }), printed('--name', 'tool', '--man-section', '8'));
  assert.equal(await man({ man_section: '3p' }), printed('--man-section', '3p'));
  assert.equal(await man({ section: '#options' }), printed('--section', 'options'));
  await assert.rejects(callTool({}, 'render', { doc, format: 'man', man_section: 0 }), invalid(/man_section must be 1 to 9/));
  await assert.rejects(callTool({}, 'render', { doc, format: 'text', name: 'tool' }), invalid(/name applies only to format man, not text/));
  await assert.rejects(callTool({}, 'render', { doc, format: 'man', width: 72 }), invalid(/width applies only to format text, not man/));
  const broken = await callTool({}, 'render', { doc: { blocks: [{ type: 'heading', level: 9, text: 'x' }] }, format: 'man' });
  assert.equal(broken.isError, true);
});
