// The book tool and render's format man: the EPUB portable-doc book writes for the same docs as files,
// checked by book --check, a cover item from a data URI, the man page render --format man prints, and
// a book too big for one reply refused naming its size.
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
import { MAX_REPLY_BYTES, TOOLS, callTool } from './tools.js';

const BIN = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-book-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const cli = (args, input) => spawnSync(process.execPath, [BIN, ...args], { input, encoding: 'utf8' });

// Synthetic: two chapters, the second with an inline data: image and a wikilink to the first.
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const INTRO = { title: 'Harbour guide', meta: { lang: 'nb' }, blocks: [{ type: 'heading', level: 1, text: 'Tides' }, { type: 'paragraph', text: 'The tide turns at noon & again at night.' }, { type: 'heading', level: 2, text: 'Moorings' }] };
const USAGE = { title: 'Ropes', blocks: [{ type: 'heading', level: 2, text: 'Knots' }, { type: 'image', src: DOT, alt: 'Dot' }, { type: 'paragraph', text: 'See [[Harbour guide]].' }] };
const DOCS = [{ name: '01-intro.json', doc: INTRO }, { name: '02-ropes.json', doc: USAGE }];

const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const book = async (args) => {
  const reply = await callTool({}, 'book', args);
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};
// The time the book was made is the one line that differs between two runs.
const read = (bytes) => unzip(bytes).map((e) => [e.name, e.data.toString('utf8').replace(/<meta property="dcterms:modified">[^<]*<\/meta>/, '')]);
const spine = (bytes) => [...new Map(read(bytes)).get('EPUB/package.opf').matchAll(/<itemref idref="([^"]+)"\/>/g)].map((m) => m[1]);

test('book is listed, local, and takes docs, title, author, lang and cover', () => {
  const tool = TOOLS.find((t) => t.name === 'book');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['docs', 'title', 'author', 'lang', 'cover']);
});

test('book of two docs is the EPUB portable-doc book writes for them as files, and book --check passes it', async () => {
  const dir = path.join(tmp, 'docs');
  fs.mkdirSync(dir);
  for (const { name, doc } of DOCS) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  const out = path.join(tmp, 'cli.epub');
  const r = cli(['book', dir, '-o', out, '--title', 'Handbook']);
  assert.equal(r.status, 0, r.stderr);
  const got = await book({ docs: DOCS, title: 'Handbook' });
  const bytes = Buffer.from(got.epub, 'base64');
  assert.equal(got.bytes, bytes.length);
  assert.equal(got.chapters, 2);
  const want = fs.readFileSync(out);
  assert.deepEqual(read(bytes).map(([name]) => name), read(want).map(([name]) => name));
  assert.deepEqual(read(bytes), read(want));
  assert.deepEqual(spine(bytes), ['chapter-1', 'chapter-2']);
  assert.deepEqual(spine(bytes), spine(want));
  assert.ok(!read(bytes).some(([name]) => name.startsWith('EPUB/images/')), 'a data: image stays inline, nothing packed');
  const file = path.join(tmp, 'mcp.epub');
  fs.writeFileSync(file, bytes);
  const check = cli(['book', '--check', file]);
  assert.equal(check.status, 0, check.stderr);
});

test('a cover data URI adds the cover-image item, and author a dc:creator', async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const got = await book({ docs: DOCS.slice(0, 1), author: 'A. Writer', lang: 'en', cover: `data:image/png;base64,${png.toString('base64')}` });
  const bytes = Buffer.from(got.epub, 'base64');
  const entries = new Map(unzip(bytes).map((e) => [e.name, e.data]));
  const opf = entries.get('EPUB/package.opf').toString('utf8');
  assert.match(opf, /<item id="cover-image" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(opf, /<dc:creator>A\. Writer<\/dc:creator>/);
  assert.match(opf, /<dc:language>en<\/dc:language>/);
  assert.match(opf, /<dc:title>Harbour guide<\/dc:title>/);
  assert.deepEqual(entries.get('EPUB/images/cover.png'), png);
  const file = path.join(tmp, 'cover.epub');
  fs.writeFileSync(file, bytes);
  assert.equal(cli(['book', '--check', file]).status, 0);
});

test('book refuses a wrong cover, a cover over the cap, no docs, a repeated name, and names an invalid doc', async () => {
  await assert.rejects(callTool({}, 'book', { docs: DOCS, cover: 'https://example.com/c.png' }), invalid(/cover must be a data:image\/png/));
  await assert.rejects(callTool({}, 'book', { docs: DOCS, cover: `data:image/png;base64,${Buffer.from('GIF89a').toString('base64')}` }), invalid(/not a png image/));
  const big = Buffer.alloc(2 * 1024 * 1024 + 1, 0x89);
  await assert.rejects(callTool({}, 'book', { docs: DOCS, cover: `data:image/png;base64,${big.toString('base64')}` }), invalid(/2097153 bytes decoded, over the 2097152/));
  await assert.rejects(callTool({}, 'book', { docs: [] }), invalid(/docs must be 1 to 50/));
  await assert.rejects(callTool({}, 'book', { docs: [DOCS[0], DOCS[0]] }), invalid(/given twice/));
  const reply = await callTool({}, 'book', { docs: [DOCS[0], { name: 'bad.json', doc: [{ type: 'nope' }] }] });
  assert.equal(reply.isError, true);
  assert.match(reply.structuredContent.error, /^bad\.json does not validate/);
});

test('a book too big for one reply is refused, naming its size', async () => {
  // Random text does not deflate much, so four chapters of 3 MB each make a book over the cap.
  const docs = Array.from({ length: 4 }, (_, i) => ({ name: `big-${i}.json`, doc: [{ type: 'paragraph', text: crypto.randomBytes(2_250_000).toString('base64') }] }));
  const reply = await callTool({}, 'book', { docs });
  assert.equal(reply.isError, true);
  assert.match(reply.structuredContent.error, new RegExp(`the book reply would be \\d+ bytes, over the ${MAX_REPLY_BYTES}`));
});

test('render format man is what portable-doc render --format man prints, with name and man_section', async () => {
  const doc = { title: 'tide', blocks: [{ type: 'heading', level: 2, text: 'Synopsis' }, { type: 'paragraph', text: 'tide [--port name]' }, { type: 'heading', level: 2, text: 'Options' }, { type: 'paragraph', text: 'Print the next tide.' }] };
  const reply = await callTool({}, 'render', { doc, format: 'man' });
  assert.equal(reply.isError, undefined, reply.content[0].text);
  const plain = cli(['render', '--format', 'man'], JSON.stringify(doc));
  assert.equal(plain.status, 0, plain.stderr);
  assert.deepEqual(reply.structuredContent, { man: plain.stdout });
  const named = await callTool({}, 'render', { doc, format: 'man', name: 'tidectl', man_section: 8 });
  const flags = cli(['render', '--format', 'man', '--name', 'tidectl', '--man-section', '8'], JSON.stringify(doc));
  assert.equal(named.structuredContent.man, flags.stdout);
  assert.match(named.structuredContent.man, /^\.TH "TIDECTL" "8"/m);
  await assert.rejects(callTool({}, 'render', { doc, format: 'man', man_section: 0 }), invalid(/man_section must be 1 to 9/));
  await assert.rejects(callTool({}, 'render', { doc, format: 'text', name: 'tide' }), invalid(/name applies only to format man, not text/));
  const broken = await callTool({}, 'render', { doc: [{ type: 'nope' }], format: 'man' });
  assert.equal(broken.isError, true);
});
