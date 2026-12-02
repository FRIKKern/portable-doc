// SPDX-License-Identifier: Apache-2.0
// The book tool and render's man format: the EPUB portable-doc book writes for the same docs saved
// as files, as base64, and the man page portable-doc render --format man prints. Synthetic docs.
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
const cli = (args, input) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });

// A 1×1 png.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const para = (id, text) => ({ id, type: 'paragraph', text });
const head = (id, level, text) => ({ id, type: 'heading', level, text });
const INTRO = { title: 'Harbour guide', meta: { lang: 'en' }, blocks: [head('intro', 1, 'Intro'), para('p1', 'Tides turn twice a day.'), head('moor', 2, 'Mooring'), para('p2', 'Tie up at the north pier.')] };
const TIDES = { title: 'Tide tables', blocks: [head('tables', 1, 'Tables'), para('p3', 'High water at noon.'), { id: 'dot', type: 'image', src: `data:image/png;base64,${PNG}`, alt: 'A dot' }] };
const DOCS = [{ name: '01-intro.json', doc: INTRO }, { name: '02-tides.json', doc: TIDES }];

const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const ok = async (name, args) => {
  const reply = await callTool({}, name, args);
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};
const entries = (bytes) => new Map(unzip(bytes).map((e) => [e.name, e.data.toString('utf8')]));
const spine = (bytes) => [...entries(bytes).get('EPUB/package.opf').matchAll(/<itemref idref="([^"]+)"\/>/g)].map((m) => m[1]);

// The book portable-doc book writes for `docs` saved in a folder of their own, with `flags`.
function cliBook(docs, flags = []) {
  const dir = fs.mkdtempSync(path.join(tmp, 'docs-'));
  for (const { name, doc } of docs) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  const out = path.join(tmp, `${path.basename(dir)}.epub`);
  const r = cli(['book', dir, '-o', out, ...flags]);
  assert.equal(r.status, 0, r.stderr);
  return fs.readFileSync(out);
}

test('book is a local tool', () => {
  const tool = TOOLS.find((t) => t.name === 'book');
  assert.equal(tool.annotations.openWorldHint, false);
  assert.deepEqual(tool.inputSchema.required, ['docs']);
});

test('book with two docs gives the EPUB portable-doc book writes for them as files, and book --check passes it', async () => {
  const { epub, bytes, chapters } = await ok('book', { docs: DOCS, title: 'Harbour book', author: 'A. Writer' });
  const book = Buffer.from(epub, 'base64');
  const written = cliBook(DOCS, ['--title', 'Harbour book', '--author', 'A. Writer']);
  assert.deepEqual([...entries(book).keys()], [...entries(written).keys()]);
  assert.deepEqual(spine(book), ['chapter-1', 'chapter-2']);
  assert.deepEqual(spine(book), spine(written));
  assert.ok(book.equals(written), 'the same bytes');
  assert.equal(bytes, book.length);
  assert.equal(chapters, 2);
  assert.match(entries(book).get('EPUB/nav.xhtml'), /chapter-1\.xhtml#[^"]+">Mooring</);
  assert.deepEqual(checkEpub(book), []);
  const file = path.join(tmp, 'from-mcp.epub');
  fs.writeFileSync(file, book);
  const checked = cli(['book', '--check', file]);
  assert.equal(checked.status, 0, checked.stderr);
});

test('a data: image is packed into the book as a file, the chapter pointing at it', async () => {
  const book = Buffer.from((await ok('book', { docs: DOCS })).epub, 'base64');
  const files = entries(book);
  assert.ok(unzip(book).find((e) => e.name === 'EPUB/images/image-1.png').data.equals(Buffer.from(PNG, 'base64')));
  assert.match(files.get('EPUB/chapter-2.xhtml'), /src="\.\/images\/image-1\.png"/);
  assert.match(files.get('EPUB/package.opf'), /<dc:title>Harbour guide<\/dc:title>/);
});

test('a cover data URI adds the cover item and a cover page first, as book --cover does', async () => {
  const { epub } = await ok('book', { docs: DOCS, title: 'Harbour book', cover: `data:image/png;base64,${PNG}` });
  const book = Buffer.from(epub, 'base64');
  const opf = entries(book).get('EPUB/package.opf');
  assert.match(opf, /<item id="cover-image" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.deepEqual(spine(book), ['cover', 'chapter-1', 'chapter-2']);
  const cover = path.join(tmp, 'cover.png');
  fs.writeFileSync(cover, Buffer.from(PNG, 'base64'));
  assert.ok(book.equals(cliBook(DOCS, ['--title', 'Harbour book', '--cover', cover])), 'the same bytes as book --cover');
});

test('book refuses a bad cover, a repeated name and a broken doc', async () => {
  await assert.rejects(callTool({}, 'book', { docs: DOCS, cover: 'https://example.com/c.png' }), invalid(/cover must be a data:image\/png;base64/));
  await assert.rejects(callTool({}, 'book', { docs: DOCS, cover: `data:image/png;base64,${Buffer.from('not a picture').toString('base64')}` }), invalid(/not a png or jpeg/));
  await assert.rejects(callTool({}, 'book', { docs: [DOCS[0], DOCS[0]] }), invalid(/used twice/));
  await assert.rejects(callTool({}, 'book', { docs: [] }), invalid(/1 to 50/));
  const broken = await callTool({}, 'book', { docs: [DOCS[0], { name: 'b.json', doc: { blocks: [{ type: 'no-such-type' }] } }] });
  assert.equal(broken.isError, true);
  assert.match(broken.structuredContent.error, /^docs\[1\]\.doc does not validate/);
});

test('a book over the reply limit is refused, naming its size', async () => {
  // Random text barely compresses: three chapters of it make a book whose base64 is past MAX_REPLY_BYTES.
  const big = (i) => ({ name: `${i}.json`, doc: { blocks: [para(`p${i}`, crypto.randomBytes(3 * 1024 * 1024).toString('base64'))] } });
  const reply = await callTool({}, 'book', { docs: [big(1), big(2), big(3)] });
  assert.equal(reply.isError, true);
  assert.match(reply.content[0].text, new RegExp(`the book reply would be \\d+ bytes, over the ${MAX_REPLY_BYTES}`));
});

test('render format man gives { man }, what render --format man prints, with name and man_section', async () => {
  const plain = cli(['render', '--format', 'man'], JSON.stringify(INTRO));
  assert.equal(plain.status, 0, plain.stderr);
  assert.deepEqual(await ok('render', { doc: INTRO, format: 'man' }), { man: plain.stdout });
  const named = cli(['render', '--format', 'man', '--name', 'harbour', '--man-section', '7'], JSON.stringify(INTRO));
  assert.equal(named.status, 0, named.stderr);
  const { man } = await ok('render', { doc: INTRO, format: 'man', name: 'harbour', man_section: 7 });
  assert.equal(man, named.stdout);
  assert.match(man, /^\.TH "?HARBOUR"? "?7"?/m);
  assert.equal((await ok('render', { doc: INTRO, format: 'man', man_section: '3p' })).man, cli(['render', '--format', 'man', '--man-section', '3p'], JSON.stringify(INTRO)).stdout);
});

test('name and man_section are for format man only, man_section 1 to 9', async () => {
  await assert.rejects(callTool({}, 'render', { doc: INTRO, format: 'markdown', name: 'x' }), invalid(/name applies only to format man, not markdown/));
  await assert.rejects(callTool({}, 'render', { doc: INTRO, man_section: 1 }), invalid(/man_section applies only to format man, not html/));
  await assert.rejects(callTool({}, 'render', { doc: INTRO, format: 'man', man_section: 0 }), invalid(/man_section must be 1 to 9/));
  await assert.rejects(callTool({}, 'render', { doc: INTRO, format: 'man', man_section: '10' }), invalid(/man_section must be 1 to 9/));
});
