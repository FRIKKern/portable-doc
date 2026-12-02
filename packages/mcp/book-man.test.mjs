// SPDX-License-Identifier: Apache-2.0
// The book tool gives the EPUB portable-doc book writes for the same docs as files, checked as book --check
// checks it; render's man format gives what portable-doc render --format man prints.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { unzip } from '../cli/zip.js';
import { checkEpub } from '../cli/epub-check.js';
import { MAX_REPLY_BYTES, TOOLS, callTool } from './tools.js';

const BIN = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-book-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Synthetic: two chapters, the second with a data: image, which the book renders as render --format html does.
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const INTRO = { title: 'Intro', blocks: [{ id: 'h1', type: 'heading', level: 1, text: 'Welcome aboard' }, { id: 'p1', type: 'paragraph', text: 'Tides turn twice a day & boats wait.' }, { id: 'h2', type: 'heading', level: 2, text: 'Charts' }] };
const TIDES = { blocks: [{ id: 't1', type: 'heading', level: 1, text: 'Tides' }, { id: 'img', type: 'image', src: DOT, alt: 'a dot' }, { id: 't2', type: 'paragraph', text: 'High water at noon.' }] };
const DOCS = [{ name: '01-intro.json', doc: INTRO }, { name: '02-tides.json', doc: TIDES }];

const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const call = (name, args) => callTool({}, name, args);
const ok = async (name, args) => {
  const reply = await call(name, args);
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};
const cli = (args, input) => {
  const r = spawnSync(process.execPath, [BIN, ...args], { input, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};
const entries = (bytes) => new Map(unzip(bytes).map((e) => [e.name, e.data.toString('utf8')]));
const spine = (opf) => [...opf.matchAll(/<itemref idref="([^"]+)"\/>/g)].map((m) => m[1]);
const unstamped = (opf) => opf.replace(/<meta property="dcterms:modified">[^<]*<\/meta>/, '');

test('book with two docs gives the EPUB portable-doc book writes for them as files, and book --check passes it', async () => {
  const folder = path.join(tmp, 'Harbour');
  fs.mkdirSync(folder);
  for (const { name, doc } of DOCS) fs.writeFileSync(path.join(folder, name), JSON.stringify(doc));
  const out = path.join(tmp, 'cli.epub');
  cli(['book', folder, '-o', out]);
  const reply = await ok('book', { docs: DOCS, title: 'Harbour' });
  const bytes = Buffer.from(reply.epub, 'base64');
  assert.equal(reply.bytes, bytes.length);
  assert.equal(reply.chapters, 2);
  const mine = entries(bytes);
  const theirs = entries(fs.readFileSync(out));
  assert.deepEqual([...mine.keys()], [...theirs.keys()]);
  const opf = mine.get('EPUB/package.opf');
  assert.deepEqual(spine(opf), spine(theirs.get('EPUB/package.opf')));
  assert.deepEqual(spine(opf), ['chapter-1', 'chapter-2']);
  assert.equal(unstamped(opf), unstamped(theirs.get('EPUB/package.opf')));
  for (const name of ['EPUB/nav.xhtml', 'EPUB/chapter-1.xhtml', 'EPUB/chapter-2.xhtml']) assert.equal(mine.get(name), theirs.get(name), name);
  assert.match(mine.get('EPUB/nav.xhtml'), /href="chapter-1.xhtml#[^"]+">Welcome aboard</);
  assert.deepEqual(checkEpub(bytes), []);
  const file = path.join(tmp, 'mcp.epub');
  fs.writeFileSync(file, bytes);
  assert.equal(spawnSync(process.execPath, [BIN, 'book', '--check', file], { encoding: 'utf8' }).status, 0);
});

test('a cover data URI adds the cover image, and author and lang go in the metadata', async () => {
  const reply = await ok('book', { docs: DOCS, cover: DOT, author: 'A. Writer', lang: 'nb' });
  const bytes = Buffer.from(reply.epub, 'base64');
  const book = unzip(bytes);
  const cover = book.find((e) => e.name === 'EPUB/images/cover.png');
  assert.ok(cover, 'the cover is in the book');
  assert.deepEqual(cover.data, Buffer.from(DOT.split(',')[1], 'base64'));
  const opf = book.find((e) => e.name === 'EPUB/package.opf').data.toString('utf8');
  assert.match(opf, /<item id="cover-image" href="images\/cover.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(opf, /<dc:creator>A. Writer<\/dc:creator>/);
  assert.match(opf, /<dc:language>nb<\/dc:language>/);
  assert.match(opf, /<dc:title>Intro<\/dc:title>/);
  assert.deepEqual(checkEpub(bytes), []);
});

test('book refuses a wrong cover, too many docs, a repeated name and an invalid doc', async () => {
  await assert.rejects(call('book', { docs: DOCS, cover: 'https://example.com/c.png' }), invalid(/cover must be a data:image\/png/));
  await assert.rejects(call('book', { docs: DOCS, cover: 'data:image/jpeg;base64,iVBORw0KGgo=' }), invalid(/not a jpeg image/));
  await assert.rejects(call('book', { docs: [] }), invalid(/docs must be 1 to 50/));
  await assert.rejects(call('book', { docs: Array.from({ length: 51 }, (_, i) => ({ name: `${i}.json`, doc: INTRO })) }), invalid(/docs must be 1 to 50/));
  await assert.rejects(call('book', { docs: [DOCS[0], DOCS[0]] }), invalid(/given twice/));
  const broken = await call('book', { docs: [DOCS[0], { name: 'bad.json', doc: { blocks: [{ type: 'heading', level: 'x' }] } }] });
  assert.equal(broken.isError, true);
  assert.match(broken.structuredContent.error, /^docs\[1\] \(bad.json\) does not validate/);
});

test('a book over MAX_REPLY_BYTES is refused, naming its size', async () => {
  const noise = crypto.randomBytes(Math.ceil(MAX_REPLY_BYTES * 1.1)).toString('base64');
  const reply = await call('book', { docs: [{ name: 'big.json', doc: { blocks: [{ type: 'paragraph', text: noise }] } }] });
  assert.equal(reply.isError, true);
  assert.match(reply.structuredContent.error, new RegExp(`^the book is \\d+ bytes, \\d+ as base64, over the ${MAX_REPLY_BYTES} one reply may carry`));
});

test('render format man equals portable-doc render --format man, with name and man_section too', async () => {
  const doc = { title: 'tide', blocks: [...INTRO.blocks, { id: 'c', type: 'code', value: 'tide --now' }] };
  assert.ok(TOOLS.find((t) => t.name === 'render').inputSchema.properties.format.enum.includes('man'));
  const { man } = await ok('render', { doc, format: 'man' });
  assert.equal(man, cli(['render', '--format', 'man'], JSON.stringify(doc)));
  assert.match(man, /^\.TH "TIDE" "1"/m);
  const named = await ok('render', { doc, format: 'man', name: 'harbour', man_section: 8 });
  assert.equal(named.man, cli(['render', '--format', 'man', '--name', 'harbour', '--man-section', '8'], JSON.stringify(doc)));
  await assert.rejects(call('render', { doc, format: 'markdown', name: 'x' }), invalid(/name applies only to format man/));
  await assert.rejects(call('render', { doc, format: 'man', man_section: 10 }), invalid(/man_section must be 1 to 9/));
  await assert.rejects(call('render', { doc, format: 'man', width: 72 }), invalid(/width applies only to format text/));
});
