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

const bin = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const cli = (args) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-mcp-book-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const dataUri = (bytes, type = 'png') => `data:image/${type};base64,${bytes.toString('base64')}`;
const intro = { title: 'Harbour guide', meta: { lang: 'nb' }, blocks: [{ type: 'heading', level: 1, text: 'Tides' }, { type: 'paragraph', content: [{ type: 'text', value: 'See ' }, { type: 'wikilink', target: 'Fuel dock', children: [] }, { type: 'text', value: ' & the map.' }] }, { type: 'heading', level: 2, text: 'Moorings' }] };
const fuel = (src) => ({ title: 'Fuel dock', blocks: [{ type: 'heading', level: 2, text: 'Diesel' }, { type: 'image', src, alt: 'Map' }] });
// The package with its one changing line, the time it was made, taken out.
const timeless = (opf) => opf.replace(/<meta property="dcterms:modified">[^<]*<\/meta>/, '');
const spine = (opf) => opf.match(/<spine>[\s\S]*<\/spine>/)[0];
const invalid = (pattern) => (e) => (assert.equal(e.code, ErrorCode.InvalidParams, e.message), assert.match(e.message, pattern), true);

test('book is local, read-only, and takes 1 to 50 docs', () => {
  const tool = TOOLS.find((t) => t.name === 'book');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['docs']);
  assert.deepEqual([tool.inputSchema.properties.docs.minItems, tool.inputSchema.properties.docs.maxItems], [1, 50]);
});

test('book of two docs is the EPUB portable-doc book writes for them as files, and book --check passes it', async () => {
  const dir = path.join(tmp, 'harbour');
  fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'img', 'map.png'), png);
  fs.writeFileSync(path.join(dir, '01-intro.json'), JSON.stringify(intro));
  fs.writeFileSync(path.join(dir, '02-fuel.json'), JSON.stringify(fuel('./img/map.png')));
  const out = path.join(tmp, 'cli.epub');
  const r = cli(['book', dir, '-o', out, '--title', 'Harbour']);
  assert.equal(r.status, 0, r.stderr);
  // The image the CLI reads from disk is sent as a data: URI.
  const reply = await callTool({}, 'book', { title: 'Harbour', docs: [{ name: '01-intro.json', doc: intro }, { name: '02-fuel.json', doc: fuel(dataUri(png)) }] });
  assert.equal(reply.isError, undefined, reply.content[0].text);
  const { epub, bytes, chapters } = reply.structuredContent;
  const book = Buffer.from(epub, 'base64');
  assert.equal(bytes, book.length);
  assert.equal(chapters, 2);
  const [ours, theirs] = [unzip(book), unzip(fs.readFileSync(out))];
  assert.deepEqual(ours.map((e) => e.name), theirs.map((e) => e.name));
  const opf = (entries) => entries.find((e) => e.name === 'EPUB/package.opf').data.toString('utf8');
  assert.equal(spine(opf(ours)), spine(opf(theirs)));
  assert.match(spine(opf(ours)), /chapter-1"\/>\n<itemref idref="chapter-2"/);
  for (const [i, e] of ours.entries()) {
    if (e.name === 'EPUB/package.opf') assert.equal(timeless(opf(ours)), timeless(opf(theirs)));
    else assert.deepEqual(e.data, theirs[i].data, e.name);
  }
  assert.deepEqual(ours.find((e) => e.name === 'EPUB/images/image-1.png').data, png);
  assert.match(ours.find((e) => e.name === 'EPUB/chapter-1.xhtml').data.toString(), /href="chapter-2\.xhtml"/, 'the wikilink links to its chapter');
  assert.deepEqual(checkEpub(book), []);
  const file = path.join(tmp, 'mcp.epub');
  fs.writeFileSync(file, book);
  const checked = cli(['book', '--check', file]);
  assert.equal(checked.status, 0, checked.stderr);
});

test('a cover data URI adds the cover item, author the creator; a cover that is not png or jpeg is refused', async () => {
  const reply = await callTool({}, 'book', { docs: [{ name: 'intro.json', doc: intro }], author: 'A. Pilot', cover: dataUri(png) });
  assert.equal(reply.isError, undefined, reply.content[0].text);
  const book = Buffer.from(reply.structuredContent.epub, 'base64');
  const entries = unzip(book);
  const opf = entries.find((e) => e.name === 'EPUB/package.opf').data.toString('utf8');
  assert.match(opf, /<item id="cover-image" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(opf, /<meta name="cover" content="cover-image"\/>/);
  assert.match(opf, /<dc:creator>A\. Pilot<\/dc:creator>/);
  assert.match(opf, /<dc:title>Harbour guide<\/dc:title>/, "the first doc's title, without title");
  assert.deepEqual(entries.find((e) => e.name === 'EPUB/images/cover.png').data, png);
  assert.deepEqual(checkEpub(book), []);
  await assert.rejects(callTool({}, 'book', { docs: [{ name: 'a.json', doc: intro }], cover: 'data:image/gif;base64,R0lGODlh' }), invalid(/cover must be a data:image\/png;base64, or data:image\/jpeg;base64, URI/));
  await assert.rejects(callTool({}, 'book', { docs: [{ name: 'a.json', doc: intro }], cover: dataUri(Buffer.from('not a png'), 'png') }), invalid(/not a png image/));
  await assert.rejects(callTool({}, 'book', { docs: [] }), invalid(/docs must hold 1 to 50/));
});

test('a book whose reply is over MAX_REPLY_BYTES is refused, naming its size', async () => {
  // Random bytes as text barely deflate, so the base64 of the book outgrows the reply.
  const big = { title: 'Big', blocks: [{ type: 'paragraph', text: crypto.randomBytes(8 * 1024 * 1024).toString('base64') }] };
  const reply = await callTool({}, 'book', { docs: [{ name: 'big.json', doc: big }] });
  assert.equal(reply.isError, true);
  const m = reply.structuredContent.error.match(/^the book reply would be (\d+) bytes, over the (\d+) one reply may carry/);
  assert.ok(m, reply.structuredContent.error);
  assert.ok(Number(m[1]) > MAX_REPLY_BYTES);
  assert.equal(Number(m[2]), MAX_REPLY_BYTES);
});

const page = {
  title: 'harbour',
  meta: { date: '2026-12-01', version: '1.2' },
  blocks: [
    { type: 'heading', level: 1, text: 'harbour' },
    { type: 'paragraph', text: 'find a berth for the night' },
    { type: 'heading', level: 2, text: 'Options' },
    { type: 'code', language: 'sh', code: 'harbour --berth 4' },
  ],
};

test('render format man is what render --format man prints, with name and man_section as --name and --man-section', async () => {
  const file = path.join(tmp, 'harbour.json');
  fs.writeFileSync(file, JSON.stringify(page));
  for (const [args, flags] of [[{}, []], [{ name: 'berth', man_section: 8 }, ['--name', 'berth', '--man-section', '8']], [{ man_section: '3p' }, ['--man-section', '3p']]]) {
    const r = cli(['render', file, '--format', 'man', ...flags]);
    assert.equal(r.status, 0, r.stderr);
    const reply = await callTool({}, 'render', { doc: page, format: 'man', ...args });
    assert.equal(reply.isError, undefined, reply.content[0].text);
    assert.deepEqual(reply.structuredContent, { man: r.stdout }, flags.join(' '));
  }
  assert.ok(TOOLS.find((t) => t.name === 'render').inputSchema.properties.format.enum.includes('man'));
  await assert.rejects(callTool({}, 'render', { doc: page, format: 'markdown', name: 'x' }), invalid(/name applies only to format man, not markdown/));
  await assert.rejects(callTool({}, 'render', { doc: page, format: 'man', man_section: 10 }), invalid(/man_section must be 1 to 9/));
  await assert.rejects(callTool({}, 'render', { doc: page, format: 'man', width: 72 }), invalid(/width applies only to format text, not man/));
  const broken = await callTool({}, 'render', { doc: { blocks: [{ type: 'heading', level: 9, text: 'x' }] }, format: 'man' });
  assert.equal(broken.isError, true);
  assert.match(broken.structuredContent.error, /does not validate/);
  assert.deepEqual(broken.structuredContent.errors.map((e) => e.code), ['value_not_allowed']);
});
