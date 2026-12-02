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
import { MAX_REPLY_BYTES, TOOLS, callTool } from './tools.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, '..', 'cli', 'bin', 'portable-doc.mjs');
const cli = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-book-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The smallest header imageSize reads as a 1 by 1 png.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])]);
const DATA_PNG = `data:image/png;base64,${PNG.toString('base64')}`;
const text = (value) => [{ type: 'text', value }];

const INTRO = {
  title: 'Intro',
  blocks: [
    { id: 'start', type: 'heading', level: 1, text: 'Getting started' },
    { id: 'p1', type: 'paragraph', content: text('Read this first.') },
    { id: 'map', type: 'image', src: DATA_PNG, alt: 'Map' },
    { id: 'more', type: 'heading', level: 2, text: 'More' },
  ],
};
const GUIDE = { title: 'Guide', blocks: [{ id: 'use', type: 'heading', level: 1, text: 'Using it' }, { id: 'p2', type: 'paragraph', content: text('Then this.') }] };
const DOCS = [{ name: '01-intro.json', doc: INTRO }, { name: '02-guide.json', doc: GUIDE }];

// The entries of an EPUB as { name: text }, its modified time left out (it is the time the book was made).
const entries = (bytes) => Object.fromEntries(unzip(bytes).map((e) => [e.name, e.name.endsWith('.png') ? e.data.toString('base64') : e.data.toString('utf8').replace(/<meta property="dcterms:modified">[^<]*<\/meta>/, '')]));
const spine = (opf) => [...opf.matchAll(/<itemref idref="([^"]+)"\/>/g)].map((m) => m[1]);

test('book is a local tool next to render', () => {
  const book = TOOLS.find((t) => t.name === 'book');
  assert.ok(book);
  assert.equal(book.annotations.openWorldHint, false);
  assert.deepEqual(book.inputSchema.required, ['docs']);
  assert.ok(TOOLS.find((t) => t.name === 'render').inputSchema.properties.format.enum.includes('man'));
});

test('book with two docs gives the base64 of the EPUB portable-doc book writes for them as files, and it passes book --check', async () => {
  const reply = await callTool({}, 'book', { docs: DOCS, title: 'Handbook' });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  const { epub, bytes, chapters } = reply.structuredContent;
  const got = Buffer.from(epub, 'base64');
  assert.equal(bytes, got.length);
  assert.equal(chapters, 2);
  assert.deepEqual(checkEpub(got), []);

  const folder = path.join(tmp, 'two');
  fs.mkdirSync(folder);
  for (const { name, doc } of DOCS) fs.writeFileSync(path.join(folder, name), JSON.stringify(doc));
  const out = path.join(tmp, 'two.epub');
  const r = cli(['book', folder, '-o', out, '--title', 'Handbook']);
  assert.equal(r.status, 0, r.stderr);
  const want = entries(fs.readFileSync(out));
  const mine = entries(got);
  assert.deepEqual(Object.keys(mine), Object.keys(want));
  assert.deepEqual(mine, want);
  assert.deepEqual(spine(mine['EPUB/package.opf']), ['chapter-1', 'chapter-2']);
  assert.match(mine['EPUB/nav.xhtml'], /href="chapter-1\.xhtml#[^"]+"/);
  // The data: image is in the book, its chapter pointing at it.
  assert.equal(mine['EPUB/images/image-1.png'], PNG.toString('base64'));
  assert.match(mine['EPUB/chapter-1.xhtml'], /src="\.\/images\/image-1\.png"/);
});

test('a cover data URI adds the cover item, and author the creator', async () => {
  const reply = await callTool({}, 'book', { docs: DOCS.slice(0, 1), cover: DATA_PNG, author: 'A. Writer', lang: 'nb' });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  const got = Buffer.from(reply.structuredContent.epub, 'base64');
  assert.deepEqual(checkEpub(got), []);
  const mine = entries(got);
  assert.match(mine['EPUB/package.opf'], /<item id="cover" href="cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(mine['EPUB/package.opf'], /<dc:creator>A\. Writer<\/dc:creator>/);
  assert.match(mine['EPUB/package.opf'], /<dc:language>nb<\/dc:language>/);
  assert.match(mine['EPUB/package.opf'], /<dc:title>Intro<\/dc:title>/);
  assert.equal(mine['EPUB/cover.png'], PNG.toString('base64'));

  const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
  await assert.rejects(callTool({}, 'book', { docs: DOCS, cover: 'data:image/gif;base64,R0lGODlh' }), invalid(/cover must be a data:image\/png/));
  await assert.rejects(callTool({}, 'book', { docs: DOCS, cover: 'data:image/png;base64,AAAA' }), invalid(/does not decode as a png/));
  await assert.rejects(callTool({}, 'book', { docs: [DOCS[0], DOCS[0]] }), invalid(/docs\[1\]\.name "01-intro\.json" is used twice/));
  await assert.rejects(callTool({}, 'book', { docs: [] }), invalid(/docs must hold 1 to 50/));
});

test('render format man equals render --format man for the same doc, name and section too', async () => {
  const file = path.join(tmp, 'tool.json');
  const doc = { title: 'mytool', blocks: [{ id: 'h', type: 'heading', level: 1, text: 'mytool' }, { id: 'p', type: 'paragraph', content: text('does one thing. A .dot and a \\backslash.') }, { id: 'o', type: 'heading', level: 2, text: 'Options' }] };
  fs.writeFileSync(file, JSON.stringify(doc));
  for (const [args, flags] of [[{}, []], [{ name: 'other', man_section: 8 }, ['--name', 'other', '--man-section', '8']], [{ man_section: '3p' }, ['--man-section', '3p']]]) {
    const reply = await callTool({}, 'render', { doc, format: 'man', ...args });
    assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
    const r = cli(['render', file, '--format', 'man', ...flags]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(reply.structuredContent.man, r.stdout);
  }
  const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
  await assert.rejects(callTool({}, 'render', { doc, format: 'markdown', name: 'x' }), invalid(/name applies only to format man, not markdown/));
  await assert.rejects(callTool({}, 'render', { doc, format: 'man', man_section: 10 }), invalid(/man_section must be 1 to 9/));
});

test('a book reply over MAX_REPLY_BYTES is refused, naming its size', async () => {
  // Random words do not deflate much, so two chapters of them make a book whose base64 is over the cap.
  const words = crypto.randomBytes(4_500_000).toString('base64');
  const big = (id) => ({ blocks: [{ id, type: 'paragraph', content: text(words) }] });
  const reply = await callTool({}, 'book', { docs: [{ name: 'a.json', doc: big('a') }, { name: 'b.json', doc: big('b') }] });
  assert.equal(reply.isError, true);
  assert.match(reply.content[0].text, new RegExp(`the book reply would be \\d+ bytes, over the ${MAX_REPLY_BYTES} one reply may carry`));
});
